export type FaultSeverity = 'critical' | 'high' | 'medium' | 'low';

export type FaultCategory = 
  | 'pressure_drop' 
  | 'branch_rupture' 
  | 'overflow' 
  | 'riser_anomaly' 
  | 'reservoir_imbalance'
  | 'leak'
  | 'blockage';

export type FaultStatus = 'active' | 'investigating' | 'resolved' | 'acknowledged';

export interface FaultAlert {
  id: string;
  category: FaultCategory;
  severity: FaultSeverity;
  status: FaultStatus;
  title: string;
  description: string;
  affectedBranch: string;
  suspectedLocation: string;
  affectedBuildings: string[];
  detectedAt: Date;
  acknowledgedAt?: Date;
  resolvedAt?: Date;
  coordinates?: { x: number; y: number };
  relatedFaults?: string[];
  metadata?: {
    pressureDrop?: number;
    flowRateChange?: number;
    affectedWashrooms?: string[];
  };
}

export interface MaintenanceTask {
  id: string;
  faultId: string;
  title: string;
  description: string;
  priority: 'urgent' | 'high' | 'medium' | 'low';
  assignedTo?: string;
  status: 'pending' | 'in_progress' | 'completed';
  createdAt: Date;
  completedAt?: Date;
  estimatedDuration?: number;
}
