package handlers

import (
	"fmt"
	"math"
	"net/http"
	"runtime"
	"strings"
	"sync"
	"time"

	"clearlove/internal/config"
	"clearlove/internal/database"
)

// SystemMetrics 服务器资源调用率与运行时指标快照（零第三方依赖，跨平台支持 Linux / Windows）
type SystemMetrics struct {
	CPUSupported  bool      `json:"cpu_supported"`
	CPUPercent    float64   `json:"cpu_percent"`
	CPUCores      int       `json:"cpu_cores"`
	LoadAvg       string    `json:"load_avg"`
	MemSupported  bool      `json:"mem_supported"`
	MemPercent    float64   `json:"mem_percent"`
	MemUsed       string    `json:"mem_used"`
	MemTotal      string    `json:"mem_total"`
	ProcMem       string    `json:"proc_mem"`
	DiskSupported bool      `json:"disk_supported"`
	DiskPercent   float64   `json:"disk_percent"`
	DiskUsed      string    `json:"disk_used"`
	DiskTotal     string    `json:"disk_total"`
	Uptime        string    `json:"uptime"`
	Goroutines    int       `json:"goroutines"`
	DBDriver      string    `json:"db_driver"`
	Platform      string    `json:"platform"`
	GoVersion     string    `json:"go_version"`
	CPUHistory    []float64 `json:"cpu_history"`
	MemHistory    []float64 `json:"mem_history"`
}

const maxMetricHistory = 30

var (
	cpuSamplerOnce sync.Once
	cpuSampleMu    sync.RWMutex
	cpuSupported   bool
	cpuLastPercent float64
	cpuHistory     []float64
	memHistory     []float64
)

func pushHistory(buf []float64, v float64) []float64 {
	buf = append(buf, v)
	if len(buf) > maxMetricHistory {
		buf = buf[len(buf)-maxMetricHistory:]
	}
	return buf
}

func clampPercent(v float64) float64 {
	if math.IsNaN(v) || math.IsInf(v, 0) || v < 0 {
		return 0
	}
	if v > 100 {
		return 100
	}
	return math.Round(v*10) / 10
}

func formatBytesIEC(b uint64) string {
	const (
		kiB = 1024
		miB = 1024 * kiB
		giB = 1024 * miB
		tiB = 1024 * giB
	)
	switch {
	case b >= tiB:
		return fmt.Sprintf("%.1f TB", float64(b)/float64(tiB))
	case b >= giB:
		return fmt.Sprintf("%.1f GB", float64(b)/float64(giB))
	case b >= miB:
		return fmt.Sprintf("%.1f MB", float64(b)/float64(miB))
	case b >= kiB:
		return fmt.Sprintf("%.1f KB", float64(b)/float64(kiB))
	default:
		return fmt.Sprintf("%d B", b)
	}
}

// ensureCPUSampler 延迟启动后台 CPU/内存采样协程（每 2 秒采样一次，首屏先做一次 100ms 快速差分采样）
func ensureCPUSampler() {
	cpuSamplerOnce.Do(func() {
		idle1, total1, ok := readCPUTimes()
		if !ok {
			if used, total, mok := readMemoryUsage(); mok && total > 0 {
				cpuSampleMu.Lock()
				memHistory = pushHistory(memHistory, clampPercent(float64(used)*100.0/float64(total)))
				cpuSampleMu.Unlock()
			}
			return
		}
		time.Sleep(100 * time.Millisecond)
		idle2, total2, ok2 := readCPUTimes()
		cpuSampleMu.Lock()
		cpuSupported = true
		if ok2 && total2 > total1 {
			dTotal := float64(total2 - total1)
			dIdle := float64(0)
			if idle2 > idle1 {
				dIdle = float64(idle2 - idle1)
			}
			cpuLastPercent = clampPercent((1.0 - dIdle/dTotal) * 100.0)
		}
		cpuHistory = pushHistory(cpuHistory, cpuLastPercent)
		if used, total, mok := readMemoryUsage(); mok && total > 0 {
			memHistory = pushHistory(memHistory, clampPercent(float64(used)*100.0/float64(total)))
		}
		cpuSampleMu.Unlock()

		go func(prevIdle, prevTotal uint64) {
			ticker := time.NewTicker(2 * time.Second)
			defer ticker.Stop()
			for range ticker.C {
				i, t, ok := readCPUTimes()
				if !ok {
					continue
				}
				var pct float64
				if t > prevTotal {
					dTotal := float64(t - prevTotal)
					dIdle := float64(0)
					if i > prevIdle {
						dIdle = float64(i - prevIdle)
					}
					pct = clampPercent((1.0 - dIdle/dTotal) * 100.0)
				}
				used, memTot, mok := readMemoryUsage()
				cpuSampleMu.Lock()
				if t > prevTotal {
					cpuLastPercent = pct
				}
				cpuHistory = pushHistory(cpuHistory, cpuLastPercent)
				if mok && memTot > 0 {
					memHistory = pushHistory(memHistory, clampPercent(float64(used)*100.0/float64(memTot)))
				}
				cpuSampleMu.Unlock()
				prevIdle, prevTotal = i, t
			}
		}(idle2, total2)
	})
}

func collectSystemMetrics() SystemMetrics {
	ensureCPUSampler()
	cpuSampleMu.RLock()
	hasCPU := cpuSupported
	cpuPct := cpuLastPercent
	cHist := append([]float64(nil), cpuHistory...)
	mHist := append([]float64(nil), memHistory...)
	cpuSampleMu.RUnlock()

	var mem runtime.MemStats
	runtime.ReadMemStats(&mem)

	dbDriver := strings.ToUpper(database.Driver)
	if dbDriver == "" {
		dbDriver = "SQLITE"
	}

	m := SystemMetrics{
		CPUSupported: hasCPU,
		CPUPercent:   cpuPct,
		CPUCores:     runtime.NumCPU(),
		LoadAvg:      readLoadAvg(),
		ProcMem:      formatBytesIEC(mem.Alloc),
		Uptime:       formatUptime(time.Since(serverBootTime)),
		Goroutines:   runtime.NumGoroutine(),
		DBDriver:     dbDriver,
		Platform:     runtime.GOOS + "/" + runtime.GOARCH,
		GoVersion:    runtime.Version(),
		CPUHistory:   cHist,
		MemHistory:   mHist,
	}

	if used, total, ok := readMemoryUsage(); ok && total > 0 {
		m.MemSupported = true
		m.MemUsed = formatBytesIEC(used)
		m.MemTotal = formatBytesIEC(total)
		m.MemPercent = clampPercent(float64(used) * 100.0 / float64(total))
	}

	diskPath := config.Cfg.DataDir
	if diskPath == "" {
		diskPath = "."
	}
	if used, total, ok := readDiskUsage(diskPath); ok && total > 0 {
		m.DiskSupported = true
		m.DiskUsed = formatBytesIEC(used)
		m.DiskTotal = formatBytesIEC(total)
		m.DiskPercent = clampPercent(float64(used) * 100.0 / float64(total))
	}
	return m
}

// AdminMetricsAPI 返回当前服务器实时资源调用率（仅已登录管理员可访问）
func AdminMetricsAPI(w http.ResponseWriter, r *http.Request) {
	if CurrentAdmin(r) == nil {
		fail(w, http.StatusUnauthorized, "未登录管理后台")
		return
	}
	noStore(w)
	okJSON(w, map[string]any{"metrics": collectSystemMetrics()})
}
