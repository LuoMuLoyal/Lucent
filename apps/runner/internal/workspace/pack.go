package workspace

// Pack selects which bootstrap template set to seed.
// OpenClaw-compatible full pack is the default product posture.
type Pack string

const (
	PackOpenClaw Pack = "openclaw"
	PackMinimal  Pack = "minimal"
	PackNone     Pack = "none"
)

func ParsePack(value string) Pack {
	switch value {
	case string(PackMinimal):
		return PackMinimal
	case string(PackNone):
		return PackNone
	default:
		return PackOpenClaw
	}
}

// MemoryMode is pluggable: local markdown, Mem0, both, or off.
type MemoryMode string

const (
	MemoryNone  MemoryMode = "none"
	MemoryLocal MemoryMode = "local"
	MemoryMem0  MemoryMode = "mem0"
	MemoryBoth  MemoryMode = "both"
)

func ParseMemoryMode(value string) MemoryMode {
	switch value {
	case string(MemoryNone):
		return MemoryNone
	case string(MemoryLocal):
		return MemoryLocal
	case string(MemoryMem0):
		return MemoryMem0
	default:
		return MemoryBoth
	}
}

func (m MemoryMode) UsesLocalFiles() bool {
	return m == MemoryLocal || m == MemoryBoth
}

func (m MemoryMode) UsesMem0() bool {
	return m == MemoryMem0 || m == MemoryBoth
}
