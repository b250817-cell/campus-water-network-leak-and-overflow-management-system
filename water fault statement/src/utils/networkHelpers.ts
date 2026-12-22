import { NodeStatus, EdgeStatus, NodeType } from '../types/network';
import { FaultSeverity } from '../types/fault';

export const getNodeColor = (status: NodeStatus): string => {
  switch (status) {
    case 'healthy':
      return '#10b981'; // green
    case 'faulty':
      return '#ef4444'; // red
    case 'warning':
      return '#f59e0b'; // orange
    case 'isolated':
      return '#6b7280'; // grey
    case 'critical':
      return '#dc2626'; // dark red
    default:
      return '#3b82f6'; // blue
  }
};

export const getEdgeColor = (status: EdgeStatus): string => {
  switch (status) {
    case 'healthy':
      return '#10b981';
    case 'faulty':
      return '#ef4444';
    case 'warning':
      return '#f59e0b';
    case 'isolated':
      return '#6b7280';
    default:
      return '#3b82f6';
  }
};

export const getNodeIcon = (type: NodeType): string => {
  switch (type) {
    case 'reservoir':
      return '🏛️';
    case 'valve':
      return '🔧';
    case 'junction':
      return '🔀';
    case 'building':
      return '🏢';
    case 'washroom':
      return '🚿';
    case 'riser':
      return '⬆️';
    default:
      return '⚪';
  }
};

export const getSeverityColor = (severity: FaultSeverity): string => {
  switch (severity) {
    case 'critical':
      return 'bg-red-100 text-red-800 border-red-300';
    case 'high':
      return 'bg-orange-100 text-orange-800 border-orange-300';
    case 'medium':
      return 'bg-yellow-100 text-yellow-800 border-yellow-300';
    case 'low':
      return 'bg-blue-100 text-blue-800 border-blue-300';
    default:
      return 'bg-gray-100 text-gray-800 border-gray-300';
  }
};

export const getSeverityBadgeColor = (severity: FaultSeverity): string => {
  switch (severity) {
    case 'critical':
      return 'bg-red-500 text-white';
    case 'high':
      return 'bg-orange-500 text-white';
    case 'medium':
      return 'bg-yellow-500 text-white';
    case 'low':
      return 'bg-blue-500 text-white';
    default:
      return 'bg-gray-500 text-white';
  }
};

export const formatPressure = (pressure?: number): string => {
  if (pressure === undefined) return 'N/A';
  return `${pressure.toFixed(1)} bar`;
};

export const formatFlowRate = (flowRate?: number): string => {
  if (flowRate === undefined) return 'N/A';
  return `${flowRate.toFixed(0)} L/min`;
};

export const formatWaterLevel = (level?: number): string => {
  if (level === undefined) return 'N/A';
  return `${level.toFixed(0)}%`;
};

export const getStatusLabel = (status: NodeStatus | EdgeStatus): string => {
  return status.charAt(0).toUpperCase() + status.slice(1);
};

export const formatTimestamp = (date: Date): string => {
  const now = new Date();
  const diffMs = now.getTime() - new Date(date).getTime();
  const diffMins = Math.floor(diffMs / 60000);
  const diffHours = Math.floor(diffMs / 3600000);
  const diffDays = Math.floor(diffMs / 86400000);

  if (diffMins < 1) return 'Just now';
  if (diffMins < 60) return `${diffMins} min ago`;
  if (diffHours < 24) return `${diffHours} hour${diffHours > 1 ? 's' : ''} ago`;
  return `${diffDays} day${diffDays > 1 ? 's' : ''} ago`;
};

export const getHealthColor = (health: number): string => {
  if (health >= 80) return 'text-green-600';
  if (health >= 60) return 'text-yellow-600';
  if (health >= 40) return 'text-orange-600';
  return 'text-red-600';
};

export const getHealthBgColor = (health: number): string => {
  if (health >= 80) return 'bg-green-500';
  if (health >= 60) return 'bg-yellow-500';
  if (health >= 40) return 'bg-orange-500';
  return 'bg-red-500';
};
