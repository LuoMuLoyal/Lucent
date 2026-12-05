import { useSettingsStore } from '@/stores/settings'
import { useGraphStore } from '@/stores/graph'
import { useTranslation } from 'react-i18next'

/**
 * Component that displays current values of important graph settings
 * Positioned to the right of the toolbar at the bottom-left corner
 *
 * LOCAL CHANGE (this fork, not upstream LightRAG): below `sm` the toolbar turns
 * horizontal and moves to the bottom centre, so these counts are lifted above it
 * and pinned to the left edge. Without that the two overlap and the numbers are
 * unreadable.
 */
const SettingsDisplay = () => {
  const { t } = useTranslation()
  const graphQueryMaxDepth = useSettingsStore.use.graphQueryMaxDepth()
  // Live counts of the rendered graph (reactive: updated on build/expand/prune).
  // Reading sigmaGraph.order/.size directly would not re-render, since
  // expand/prune mutate the graph in place.
  const graphNodeCount = useGraphStore.use.graphNodeCount()
  const graphEdgeCount = useGraphStore.use.graphEdgeCount()

  return (
    <div className="absolute bottom-4 left-[calc(1rem+2.5rem)] flex items-center gap-2 text-xs text-gray-400 max-sm:bottom-16 max-sm:left-4">
      <div>{t('graphPanel.sideBar.settings.depth')}: {graphQueryMaxDepth}</div>
      <div>{t('graphPanel.sideBar.settings.node')}: {graphNodeCount}</div>
      <div>{t('graphPanel.sideBar.settings.edge')}: {graphEdgeCount}</div>
    </div>
  )
}

export default SettingsDisplay
