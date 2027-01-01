package util

import (
	"context"
	"fmt"
	"net"
	"time"
)

func IsPrivateIP(ip net.IP) bool {
	return ip.IsLoopback() || ip.IsPrivate() || ip.IsLinkLocalUnicast() ||
		ip.IsLinkLocalMulticast() || ip.IsUnspecified() || ip.IsMulticast()
}

// GuardedDial 返回带内网校验的拨号函数：域名解析后逐 IP 校验，
// 仅连接通过校验的 IP，消除"校验时公网、拨号时内网"的 DNS rebinding 窗口。
func GuardedDial(allowLocal bool) func(ctx context.Context, network, addr string) (net.Conn, error) {
	dialer := &net.Dialer{Timeout: 15 * time.Second, KeepAlive: 30 * time.Second}
	return func(ctx context.Context, network, addr string) (net.Conn, error) {
		host, port, err := net.SplitHostPort(addr)
		if err != nil {
			return nil, err
		}
		if allowLocal {
			return dialer.DialContext(ctx, network, net.JoinHostPort(host, port))
		}
		if ip := net.ParseIP(host); ip != nil {
			if IsPrivateIP(ip) {
				return nil, fmt.Errorf("禁止连接内网地址 %s", ip)
			}
			return dialer.DialContext(ctx, network, net.JoinHostPort(host, port))
		}
		ips, err := net.DefaultResolver.LookupIPAddr(ctx, host)
		if err != nil {
			return nil, err
		}
		var lastErr error
		for _, ipa := range ips {
			if IsPrivateIP(ipa.IP) {
				lastErr = fmt.Errorf("禁止连接内网地址（%s 解析到 %s）", host, ipa.IP)
				continue
			}
			conn, err := dialer.DialContext(ctx, network, net.JoinHostPort(ipa.IP.String(), port))
			if err == nil {
				return conn, nil
			}
			lastErr = err
		}
		if lastErr == nil {
			lastErr = fmt.Errorf("无法解析主机 %s", host)
		}
		return nil, lastErr
	}
}
