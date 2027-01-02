//go:build !linux && !windows

package handlers

func readCPUTimes() (idle, total uint64, ok bool) { return 0, 0, false }

func readMemoryUsage() (used, total uint64, ok bool) { return 0, 0, false }

func readDiskUsage(path string) (used, total uint64, ok bool) { return 0, 0, false }

func readLoadAvg() string { return "" }
