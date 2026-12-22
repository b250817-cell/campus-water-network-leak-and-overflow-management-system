import React, { useCallback, useMemo, useState } from 'react';
import ReactFlow, {
  Node,
  Edge,
  Controls,
  Background,
  useNodesState,
  useEdgesState,
  BackgroundVariant,
  Panel,
  MarkerType,
} from 'reactflow';
import 'reactflow/dist/style.css';
import { CustomNode } from './CustomNode';
import { CustomEdge } from './CustomEdge';
import { NetworkTopology, NodeStatus, EdgeStatus } from '../../types/network';
import { Button } from '../common/Button';
import { Filter } from 'lucide-react';
import { MapLegend } from './MapLegend';

interface NetworkMapProps {
  topology: NetworkTopology;
  onNodeClick?: (nodeId: string) => void;
  onEdgeClick?: (edgeId: string) => void;
  simulatedChanges?: {
    nodes?: { id: string; status: NodeStatus }[];
    edges?: { id: string; status: EdgeStatus }[];
  };
}

const nodeTypes = {
  custom: CustomNode,
};

const edgeTypes = {
  custom: CustomEdge,
};

export const NetworkMap: React.FC<NetworkMapProps> = ({
  topology,
  onNodeClick,
  onEdgeClick,
  simulatedChanges,
}) => {
  const [filterStatus, setFilterStatus] = useState<string>('all');

  // Convert topology to ReactFlow format
  const initialNodes: Node[] = useMemo(() => {
    return topology.nodes.map((node) => {
      // Apply simulated changes if any
      let status = node.status;
      if (simulatedChanges?.nodes) {
        const change = simulatedChanges.nodes.find((n) => n.id === node.id);
        if (change) status = change.status;
      }

      return {
        id: node.id,
        type: 'custom',
        position: node.position,
        data: {
          ...node.data,
          status,
        },
      };
    });
  }, [topology.nodes, simulatedChanges]);

  const initialEdges: Edge[] = useMemo(() => {
    return topology.edges.map((edge) => {
      // Apply simulated changes if any
      let status = edge.status;
      if (simulatedChanges?.edges) {
        const change = simulatedChanges.edges.find((e) => e.id === edge.id);
        if (change) status = change.status;
      }

      const color = status === 'healthy' ? '#10b981' : 
                    status === 'faulty' ? '#ef4444' : 
                    status === 'warning' ? '#f59e0b' : '#6b7280';

      return {
        id: edge.id,
        source: edge.source,
        target: edge.target,
        type: 'custom',
        animated: edge.animated || status === 'healthy',
        label: edge.label,
        data: {
          ...edge.data,
          status,
        },
        style: {
          stroke: color,
          strokeWidth: 3,
        },
        markerEnd: {
          type: MarkerType.ArrowClosed,
          color: color,
          width: 20,
          height: 20,
        },
      };
    });
  }, [topology.edges, simulatedChanges]);

  const [nodes, setNodes, onNodesChange] = useNodesState(initialNodes);
  const [edges, setEdges, onEdgesChange] = useEdgesState(initialEdges);

  // Update nodes and edges when topology or simulated changes update
  React.useEffect(() => {
    setNodes(initialNodes);
  }, [initialNodes, setNodes]);

  React.useEffect(() => {
    setEdges(initialEdges);
  }, [initialEdges, setEdges]);

  // Filter nodes and edges
  const filteredNodes = useMemo(() => {
    if (filterStatus === 'all') return nodes;
    return nodes.filter((node) => node.data.status === filterStatus);
  }, [nodes, filterStatus]);

  const filteredEdges = useMemo(() => {
    if (filterStatus === 'all') return edges;
    // Only show edges connected to filtered nodes
    const filteredNodeIds = new Set(filteredNodes.map((n) => n.id));
    return edges.filter(
      (edge) => filteredNodeIds.has(edge.source) && filteredNodeIds.has(edge.target)
    );
  }, [edges, filteredNodes, filterStatus]);

  const handleNodeClick = useCallback(
    (_: React.MouseEvent, node: Node) => {
      if (onNodeClick) {
        onNodeClick(node.id);
      }
    },
    [onNodeClick]
  );

  const handleEdgeClick = useCallback(
    (_: React.MouseEvent, edge: Edge) => {
      if (onEdgeClick) {
        onEdgeClick(edge.id);
      }
    },
    [onEdgeClick]
  );

  return (
    <div className="h-full w-full relative bg-gray-50 rounded-lg border border-gray-200">
      <ReactFlow
        nodes={filteredNodes}
        edges={filteredEdges}
        onNodesChange={onNodesChange}
        onEdgesChange={onEdgesChange}
        onNodeClick={handleNodeClick}
        onEdgeClick={handleEdgeClick}
        nodeTypes={nodeTypes}
        edgeTypes={edgeTypes}
        fitView
        minZoom={0.1}
        maxZoom={2}
        defaultEdgeOptions={{
          type: 'custom',
        }}
      >
        <Background variant={BackgroundVariant.Dots} gap={16} size={1} color="#e5e7eb" />
        <Controls />

        {/* Custom Panels */}
        <Panel position="top-left" className="bg-white rounded-lg shadow-lg p-4 m-4">
          <div className="flex items-center space-x-2">
            <Filter size={18} className="text-gray-600" />
            <select
              value={filterStatus}
              onChange={(e) => setFilterStatus(e.target.value)}
              className="text-sm border border-gray-300 rounded px-2 py-1 focus:outline-none focus:ring-2 focus:ring-teal-500"
            >
              <option value="all">All Components</option>
              <option value="healthy">Healthy Only</option>
              <option value="faulty">Faulty Only</option>
              <option value="warning">Warning Only</option>
              <option value="isolated">Isolated Only</option>
            </select>
          </div>
        </Panel>

        <Panel position="top-right" className="m-4">
          <MapLegend />
        </Panel>

        {simulatedChanges && (
          <Panel position="bottom-center" className="bg-yellow-100 border-2 border-yellow-500 rounded-lg shadow-lg p-4 m-4">
            <div className="flex items-center space-x-3">
              <div className="animate-pulse">
                <div className="h-3 w-3 bg-yellow-500 rounded-full"></div>
              </div>
              <span className="text-sm font-semibold text-yellow-800">
                SIMULATION MODE - Preview of valve isolation impact
              </span>
            </div>
          </Panel>
        )}
      </ReactFlow>
    </div>
  );
};
