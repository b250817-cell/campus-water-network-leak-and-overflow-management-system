import React, { memo } from 'react';
import { Handle, Position, NodeProps } from 'reactflow';
import { 
  Droplet, 
  Settings, 
  Split, 
  Building2, 
  Bath, 
  ArrowUpCircle 
} from 'lucide-react';
import { NodeType, NodeStatus } from '../../types/network';
import { getNodeColor } from '../../utils/networkHelpers';

const getNodeIcon = (type: NodeType) => {
  switch (type) {
    case 'reservoir':
      return Droplet;
    case 'valve':
      return Settings;
    case 'junction':
      return Split;
    case 'building':
      return Building2;
    case 'washroom':
      return Bath;
    case 'riser':
      return ArrowUpCircle;
    default:
      return Droplet;
  }
};

export const CustomNode = memo(({ data }: NodeProps) => {
  const Icon = getNodeIcon(data.type as NodeType);
  const color = getNodeColor(data.status as NodeStatus);
  const isCritical = data.building?.isCritical;

  return (
    <div className="relative">
      <Handle type="target" position={Position.Top} className="!bg-gray-400 !w-2 !h-2" />
      
      <div
        className="px-4 py-3 rounded-lg border-2 shadow-lg min-w-[120px] bg-white transition-all duration-200 hover:shadow-xl"
        style={{ borderColor: color }}
      >
        <div className="flex items-center space-x-2">
          <div
            className="p-1.5 rounded"
            style={{ backgroundColor: color + '20' }}
          >
            <Icon size={18} style={{ color }} />
          </div>
          <div className="flex-1 min-w-0">
            <div className="flex items-center space-x-1">
              <p className="text-xs font-semibold text-gray-900 truncate">{data.name}</p>
              {isCritical && (
                <span className="text-red-500 text-xs" title="Critical Facility">
                  ⚠️
                </span>
              )}
            </div>
            {data.pressure !== undefined && (
              <p className="text-xs text-gray-600">{data.pressure.toFixed(1)} bar</p>
            )}
            {data.waterLevel !== undefined && (
              <p className="text-xs text-gray-600">{data.waterLevel.toFixed(0)}%</p>
            )}
          </div>
        </div>
        
        {/* Status indicator dot */}
        <div className="absolute -top-1 -right-1">
          <div
            className="w-3 h-3 rounded-full border-2 border-white"
            style={{ backgroundColor: color }}
          />
        </div>
      </div>

      <Handle type="source" position={Position.Bottom} className="!bg-gray-400 !w-2 !h-2" />
    </div>
  );
});

CustomNode.displayName = 'CustomNode';
