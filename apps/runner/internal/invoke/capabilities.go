package invoke

// Capability ids declared/approved with Lucent RunnerDevice.
// Aligned with OpenClaw node + file-transfer command surface (see VENDOR.md).
const (
	SystemRun      = "system.run"
	SystemWhich    = "system.which"
	FileFetch      = "file.fetch"
	FileWrite      = "file.write"
	FileStat       = "file.stat"
	DirList        = "dir.list"
	McpToolsCall   = "mcp.tools.call"
)

// DefaultDeclared is the first-release capability surface.
var DefaultDeclared = []string{
	SystemRun,
	SystemWhich,
	FileFetch,
	FileWrite,
	FileStat,
	DirList,
	McpToolsCall,
}
