import React from 'react'
import { useTranslation } from 'react-i18next'
import { useGraphStore } from '@/stores/graph'
import { Card } from '@/components/ui/Card'
import { edgeColorInferred } from '@/lib/constants'
import { ScrollArea } from '@/components/ui/ScrollArea'

interface LegendProps {
  className?: string
}

const Legend: React.FC<LegendProps> = ({ className }) => {
  const { t } = useTranslation()
  const typeColorMap = useGraphStore.use.typeColorMap()

  if (!typeColorMap || typeColorMap.size === 0) {
    return null
  }

  return (
    <Card className={`p-2 max-w-xs ${className}`}>
      <h3 className="text-sm font-medium mb-2">{t('graphPanel.legend')}</h3>
      <ScrollArea className="max-h-80">
        <div className="flex flex-col gap-1">
          {Array.from(typeColorMap.entries()).map(([type, color]) => (
            <div key={type} className="flex items-center gap-2">
              <div
                className="w-4 h-4 rounded-full"
                style={{ backgroundColor: color }}
              />
              <span className="text-xs truncate" title={type}>
                {t(`graphPanel.nodeTypes.${String(type).toLowerCase().replace(/\s+/g, '')}`, type)}
              </span>
            </div>
          ))}
        </div>

        {/* LOCAL CHANGE (this fork, not upstream LightRAG): the node colours
            above say what section a document is in; these two lines say what an
            edge means. Without them a reader cannot tell a link the corpus
            states from one the similarity measure guessed. */}
        <div className="mt-2 flex flex-col gap-1 border-t pt-2">
          <div className="flex items-center gap-2">
            <div className="h-0.5 w-4" style={{ backgroundColor: '#888888' }} />
            <span className="text-xs">asserted</span>
          </div>
          <div className="flex items-center gap-2">
            <div className="h-0.5 w-4" style={{ backgroundColor: edgeColorInferred }} />
            <span className="text-xs">inferred</span>
          </div>
        </div>
      </ScrollArea>
    </Card>
  )
}

export default Legend
