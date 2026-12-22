import React from 'react';
import { EdgeProps, getBezierPath } from 'reactflow';
import { EdgeStatus } from '../../types/network';
import { getEdgeColor } from '../../utils/networkHelpers';

export const CustomEdge: React.FC<EdgeProps> = ({
  id,
  sourceX,
  sourceY,
  targetX,
  targetY,
  sourcePosition,
  targetPosition,
  data,
  markerEnd,
}) => {
  const [edgePath] = getBezierPath({
    sourceX,
    sourceY,
    sourcePosition,
    targetX,
    targetY,
    targetPosition,
  });

  const status = data?.status as EdgeStatus;
  const color = getEdgeColor(status);
  const isAnimated = status === 'healthy' || status === 'warning';

  return (
    <>
      <path
        id={id}
        className="react-flow__edge-path"
        d={edgePath}
        strokeWidth={4}
        stroke={color}
        fill="none"
        markerEnd={markerEnd}
        style={{
          strokeDasharray: isAnimated ? '5, 5' : 'none',
          animation: isAnimated ? 'dashdraw 0.5s linear infinite' : 'none',
        }}
      />
      {data?.label && (
        <text>
          <textPath
            href={`#${id}`}
            style={{ fontSize: 10, fill: color, fontWeight: 'bold' }}
            startOffset="50%"
            textAnchor="middle"
          >
            {data.label}
          </textPath>
        </text>
      )}
      <style>{`
        @keyframes dashdraw {
          to {
            stroke-dashoffset: -10;
          }
        }
      `}</style>
    </>
  );
};
