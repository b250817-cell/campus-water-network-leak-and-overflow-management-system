import React, { useEffect, useState } from 'react';
import { useOutletContext } from 'react-router-dom';
import { 
  Droplets, 
  Network, 
  Settings, 
  AlertTriangle,
  Bell,
  Building2,
  Activity
} from 'lucide-react';
import { StatCard } from '../components/dashboard/StatCard';
import { Card } from '../components/common/Card';
import { Badge } from '../components/common/Badge';
import { DashboardStats, Campus } from '../types/dashboard';
import { FaultAlert } from '../types/fault';
import { apiService } from '../services/api';
import { LoadingSpinner } from '../components/common/LoadingSpinner';
import { getHealthColor, getHealthBgColor } from '../utils/networkHelpers';
import { FaultAlertCard } from '../components/alerts/FaultAlertCard';

export const Dashboard: React.FC = () => {
  const { selectedCampus } = useOutletContext<{ selectedCampus: Campus }>();
  const [stats, setStats] = useState<DashboardStats | null>(null);
  const [recentAlerts, setRecentAlerts] = useState<FaultAlert[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const loadDashboardData = async () => {
      setLoading(true);
      try {
        const [statsData, alertsData] = await Promise.all([
          apiService.getDashboardStats(selectedCampus.id),
          apiService.getFaultAlerts(selectedCampus.id),
        ]);
        setStats(statsData);
        setRecentAlerts(alertsData.slice(0, 3));
      } catch (error) {
        console.error('Failed to load dashboard data:', error);
      } finally {
        setLoading(false);
      }
    };

    loadDashboardData();
  }, [selectedCampus.id]);

  if (loading || !stats) {
    return <LoadingSpinner size="lg" text="Loading dashboard..." />;
  }

  return (
    <div className="space-y-6">
      {/* Welcome Section */}
      <div>
        <h1 className="text-2xl font-bold text-gray-900">Welcome to Water Network Monitoring</h1>
        <p className="text-gray-600 mt-1">
          Real-time monitoring and fault detection for {selectedCampus.name}
        </p>
      </div>

      {/* Stats Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
        <StatCard
          title="Total Reservoirs"
          value={stats.totalReservoirs}
          icon={Droplets}
          iconColor="bg-blue-500"
        />
        <StatCard
          title="Pipeline Segments"
          value={stats.totalPipelines}
          icon={Network}
          iconColor="bg-teal-500"
        />
        <StatCard
          title="Active Valves"
          value={stats.activeValves}
          icon={Settings}
          iconColor="bg-purple-500"
        />
        <StatCard
          title="Detected Faults"
          value={stats.detectedFaults}
          icon={AlertTriangle}
          iconColor="bg-red-500"
        />
      </div>

      {/* Secondary Stats */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
        <StatCard
          title="Active Alerts"
          value={stats.activeAlerts}
          icon={Bell}
          iconColor="bg-orange-500"
          subtitle="Requiring immediate attention"
        />
        <StatCard
          title="Affected Blocks"
          value={stats.affectedBlocks}
          icon={Building2}
          iconColor="bg-indigo-500"
          subtitle="Buildings with water issues"
        />
        <StatCard
          title="Network Health"
          value={`${stats.networkHealth}%`}
          icon={Activity}
          iconColor="bg-green-500"
        />
      </div>

      {/* Operational Status Section */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Network Health */}
        <Card>
          <h3 className="text-lg font-semibold text-gray-800 mb-4">Network Health Status</h3>
          <div className="space-y-4">
            <div>
              <div className="flex items-center justify-between mb-2">
                <span className="text-sm text-gray-600">Overall Health</span>
                <span className={`text-2xl font-bold ${getHealthColor(stats.networkHealth)}`}>
                  {stats.networkHealth}%
                </span>
              </div>
              <div className="w-full bg-gray-200 rounded-full h-3">
                <div
                  className={`h-3 rounded-full transition-all duration-500 ${getHealthBgColor(stats.networkHealth)}`}
                  style={{ width: `${stats.networkHealth}%` }}
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-4 pt-4 border-t border-gray-200">
              <div>
                <p className="text-xs text-gray-600 mb-1">Active Faults</p>
                <p className="text-2xl font-bold text-red-600">{stats.detectedFaults}</p>
              </div>
              <div>
                <p className="text-xs text-gray-600 mb-1">Distribution Status</p>
                <Badge
                  variant={
                    stats.waterDistributionStatus === 'normal' ? 'success' :
                    stats.waterDistributionStatus === 'warning' ? 'warning' : 'danger'
                  }
                >
                  {stats.waterDistributionStatus.toUpperCase()}
                </Badge>
              </div>
            </div>
          </div>
        </Card>

        {/* Critical Alerts Summary */}
        <Card>
          <div className="flex items-center justify-between mb-4">
            <h3 className="text-lg font-semibold text-gray-800">Critical Status Overview</h3>
            <Badge variant="danger" size="sm">{stats.activeAlerts} Active</Badge>
          </div>
          <div className="space-y-3">
            <div className="flex items-center justify-between p-3 bg-red-50 rounded-lg border border-red-200">
              <div className="flex items-center space-x-3">
                <AlertTriangle className="text-red-600" size={20} />
                <div>
                  <p className="text-sm font-medium text-red-900">Critical Faults</p>
                  <p className="text-xs text-red-700">Requiring immediate action</p>
                </div>
              </div>
              <span className="text-2xl font-bold text-red-600">
                {recentAlerts.filter(a => a.severity === 'critical').length}
              </span>
            </div>

            <div className="flex items-center justify-between p-3 bg-orange-50 rounded-lg border border-orange-200">
              <div className="flex items-center space-x-3">
                <Building2 className="text-orange-600" size={20} />
                <div>
                  <p className="text-sm font-medium text-orange-900">Affected Buildings</p>
                  <p className="text-xs text-orange-700">Including critical facilities</p>
                </div>
              </div>
              <span className="text-2xl font-bold text-orange-600">{stats.affectedBlocks}</span>
            </div>

            <div className="flex items-center justify-between p-3 bg-yellow-50 rounded-lg border border-yellow-200">
              <div className="flex items-center space-x-3">
                <Bell className="text-yellow-600" size={20} />
                <div>
                  <p className="text-sm font-medium text-yellow-900">Pending Actions</p>
                  <p className="text-xs text-yellow-700">Maintenance tasks</p>
                </div>
              </div>
              <span className="text-2xl font-bold text-yellow-600">{stats.activeAlerts}</span>
            </div>
          </div>
        </Card>
      </div>

      {/* Recent Alerts */}
      <div>
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-xl font-semibold text-gray-800">Recent Fault Alerts</h2>
          <a href="/faults" className="text-sm text-teal-600 hover:text-teal-700 font-medium">
            View All →
          </a>
        </div>
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {recentAlerts.map((alert) => (
            <FaultAlertCard key={alert.id} alert={alert} />
          ))}
        </div>
        {recentAlerts.length === 0 && (
          <Card>
            <div className="text-center py-8">
              <AlertTriangle size={48} className="text-gray-400 mx-auto mb-3" />
              <p className="text-gray-600">No active fault alerts</p>
              <p className="text-sm text-gray-500 mt-1">Network is operating normally</p>
            </div>
          </Card>
        )}
      </div>
    </div>
  );
};
