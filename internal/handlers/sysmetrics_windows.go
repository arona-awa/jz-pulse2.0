//go:build windows

package handlers

import (
	"path/filepath"
	"syscall"
	"unsafe"
)

var (
	modKernel32             = syscall.NewLazyDLL("kernel32.dll")
	procGetSystemTimes      = modKernel32.NewProc("GetSystemTimes")
	procGlobalMemoryStatus  = modKernel32.NewProc("GlobalMemoryStatusEx")
	procGetDiskFreeSpaceExW = modKernel32.NewProc("GetDiskFreeSpaceExW")
)

type filetime struct {
	LowDateTime  uint32
	HighDateTime uint32
}

func (f filetime) uint64() uint64 {
	return uint64(f.HighDateTime)<<32 | uint64(f.LowDateTime)
}

func readCPUTimes() (idle, total uint64, ok bool) {
	var idleFT, kernelFT, userFT filetime
	r1, _, _ := procGetSystemTimes.Call(
		uintptr(unsafe.Pointer(&idleFT)),
		uintptr(unsafe.Pointer(&kernelFT)),
		uintptr(unsafe.Pointer(&userFT)),
	)
	if r1 == 0 {
		return 0, 0, false
	}
	idle = idleFT.uint64()
	// Windows 的 kernelTime 已包含 idleTime，因此 total = kernel + user
	total = kernelFT.uint64() + userFT.uint64()
	if total == 0 {
		return 0, 0, false
	}
	return idle, total, true
}

type memoryStatusEx struct {
	Length               uint32
	MemoryLoad           uint32
	TotalPhys            uint64
	AvailPhys            uint64
	TotalPageFile        uint64
	AvailPageFile        uint64
	TotalVirtual         uint64
	AvailVirtual         uint64
	AvailExtendedVirtual uint64
}

func readMemoryUsage() (used, total uint64, ok bool) {
	var ms memoryStatusEx
	ms.Length = uint32(unsafe.Sizeof(ms))
	r1, _, _ := procGlobalMemoryStatus.Call(uintptr(unsafe.Pointer(&ms)))
	if r1 == 0 || ms.TotalPhys == 0 {
		return 0, 0, false
	}
	avail := ms.AvailPhys
	if avail > ms.TotalPhys {
		avail = ms.TotalPhys
	}
	return ms.TotalPhys - avail, ms.TotalPhys, true
}

func readDiskUsage(path string) (used, total uint64, ok bool) {
	abs, err := filepath.Abs(path)
	if err != nil {
		abs = "."
	}
	ptr, err := syscall.UTF16PtrFromString(abs)
	if err != nil {
		return 0, 0, false
	}
	var freeAvail, totalBytes, totalFree uint64
	r1, _, _ := procGetDiskFreeSpaceExW.Call(
		uintptr(unsafe.Pointer(ptr)),
		uintptr(unsafe.Pointer(&freeAvail)),
		uintptr(unsafe.Pointer(&totalBytes)),
		uintptr(unsafe.Pointer(&totalFree)),
	)
	if r1 == 0 || totalBytes == 0 {
		return 0, 0, false
	}
	if totalFree > totalBytes {
		totalFree = totalBytes
	}
	return totalBytes - totalFree, totalBytes, true
}

func readLoadAvg() string {
	return ""
}
