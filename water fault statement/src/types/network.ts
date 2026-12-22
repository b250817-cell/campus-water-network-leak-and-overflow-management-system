export type NodeType = 'reservoir' | 'valve' | 'junction' | 'building' | 'washroom' | 'riser';

export type NodeStatus = 'healthy' | 'faulty' | 'warning' | 'isolated' | 'critical';

export type EdgeStatus = 'healthy' | 'faulty' | 'warning' | 'isolated';

export type BuildingCategory = 'academic' | 'laboratory' | 'administrative' | 'residential' | 'washroom';

export interface NetworkNode {
  id: string;
  type: NodeType;
  status: NodeStatus;
  label: string;
  position: { x: number; y: number };
  data: {
    name: string;
    type: NodeType;
    status: NodeStatus;
    pressure?: number;
    flowRate?: number;
    waterLevel?: number;
    capacity?: number;
    building?: {
      category: BuildingCategory;
      isCritical: boolean;
      occupancy?: number;
    };
    connectedNodes?: string[];
  };
}

export interface NetworkEdge {
  id: string;
  source: string;
  target: string;
  type: 'default' | 'step' | 'smoothstep';
  status: EdgeStatus;
  animated?: boolean;
  label?: string;
  data: {
    pipelineId: string;
    status: EdgeStatus;
    pressure?: number;
    flowRate?: number;
    length?: number;
    diameter?: number;
  };
}

export interface NetworkTopology {
  nodes: NetworkNode[];
  edges: NetworkEdge[];
}

export interface ReservoirData {
  id: string;
  name: string;
  waterLevel: number;
  capacity: number;
  status: NodeStatus;
  supplyingBlocks: string[];
  pressure: number;
}

export interface ValveData {
  id: string;
  name: string;
  status: 'open' | 'closed' | 'partial';
  position: number;
  connectedPipelines: string[];
  upstreamNodes: string[];
  downstreamNodes: string[];
}

export interface SimulationResult {
  valveId: string;
  isolatedPipelines: string[];
  affectedBuildings: string[];
  criticalBuildingsAtRisk: string[];
  warnings: string[];
  estimatedPressureDrops: { nodeId: string; pressure: number }[];
}
