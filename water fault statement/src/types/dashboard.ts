export interface DashboardStats {
  totalReservoirs: number;
  totalPipelines: number;
  activeValves: number;
  detectedFaults: number;
  activeAlerts: number;
  affectedBlocks: number;
  networkHealth: number;
  waterDistributionStatus: 'normal' | 'warning' | 'critical';
}

export interface Campus {
  id: string;
  name: string;
  location: string;
  totalBlocks: number;
  totalReservoirs: number;
}

export interface NotificationItem {
  id: string;
  type: 'fault' | 'maintenance' | 'system' | 'warning';
  title: string;
  message: string;
  timestamp: Date;
  read: boolean;
  severity?: 'low' | 'medium' | 'high' | 'critical';
}
