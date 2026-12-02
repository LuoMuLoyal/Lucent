// Package http 是编排器的入站适配器。
//
// 它只提供运维端点（/healthz、/metrics），不对外提供业务接口 —— 编排器的
// 业务入口是队列，不是 HTTP。这与 Node 侧 worker 的探针是同一处置。
//
// 用 gin 而不是 net/http：本仓库的 Go 侧统一用 gin（既定选型），这样将来
// 编排器真需要业务 API（暂停队列、调整配额、死信重放）时不用再换框架，
// 中间件与错误处理的写法也和其余 Go 服务一致。
package http

import (
	"net/http"

	"github.com/gin-gonic/gin"
)

// HealthPath 是存活探针路径。
const HealthPath = "/healthz"

// HealthHandler 只回答「这个进程还在跑」。
//
// 刻意不查 Redis：依赖抖动时重启编排器没有意义（它没有需要排空的在途
// 作业），而把依赖状态混进存活探针会让「Redis 挂了」表现成「编排器挂了」。
// 依赖健康由 /metrics 上的采样失败计数表达。
func HealthHandler() gin.HandlerFunc {
	return func(c *gin.Context) {
		c.JSON(http.StatusOK, gin.H{"status": "ok"})
	}
}
