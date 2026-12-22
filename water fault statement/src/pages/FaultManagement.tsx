import React, { useState } from 'react';
import { useOutletContext } from 'react-router-dom';
import { Search, Filter, AlertTriangle } from 'lucide-react';
import { Card } from '../components/common/Card';
import { LoadingSpinner } from '../components/common/LoadingSpinner';
import { FaultAlertCard } from '../components/alerts/FaultAlertCard';
import { Campus } from '../types/dashboard';
import { FaultSeverity, FaultStatus } from '../types/fault';
import { useFaultAlerts } from '../hooks/useFaultAlerts';

export const FaultManagement: React.FC = () => {
  const { selectedCampus } = useOutletContext<{ selectedCampus: Campus }>();
  const { alerts, loading } = useFaultAlerts(selectedCampus.id);
  
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedSeverity, setSelectedSeverity] = useState<FaultSeverity | 'all'>('all');
  const [selectedStatus, setSelectedStatus] = useState<FaultStatus | 'all'>('all');

  const filteredAlerts = alerts.filter((alert) => {
    const matchesSearch = 
      alert.title.toLowerCase().includes(searchTerm.toLowerCase()) ||
      alert.description.toLowerCase().includes(searchTerm.toLowerCase()) ||
      alert.affectedBranch.toLowerCase().includes(searchTerm.toLowerCase());
    
    const matchesSeverity = selectedSeverity === 'all' || alert.severity === selectedSeverity;
    const matchesStatus = selectedStatus === 'all' || alert.status === selectedStatus;

    return matchesSearch && matchesSeverity && matchesStatus;
  });

  if (loading) {
    return <LoadingSpinner size="lg" text="Loading fault alerts..." />;
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div>
        <h1 className="text-2xl font-bold text-gray-900">Fault Alert Management</h1>
        <p className="text-gray-600 mt-1">
          Monitor and manage water distribution faults for {selectedCampus.name}
        </p>
      </div>

      {/* Stats Summary */}
      <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
        <Card className="bg-red-50 border-red-200">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-sm text-red-700 font-medium">Critical</p>
              <p className="text-3xl font-bold text-red-900 mt-1">
                {alerts.filter((a) => a.severity === 'critical').length}
              </p>
            </div>
            <div className="p-3 bg-red-100 rounded-lg">
              <AlertTriangle className="text-red-600" size={24} />
            </div>
          </div>
        </Card>

        <Card className="bg-orange-50 border-orange-200">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-sm text-orange-700 font-medium">High</p>
              <p className="text-3xl font-bold text-orange-900 mt-1">
                {alerts.filter((a) => a.severity === 'high').length}
              </p>
            </div>
            <div className="p-3 bg-orange-100 rounded-lg">
              <AlertTriangle className="text-orange-600" size={24} />
            </div>
          </div>
        </Card>

        <Card className="bg-yellow-50 border-yellow-200">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-sm text-yellow-700 font-medium">Medium</p>
              <p className="text-3xl font-bold text-yellow-900 mt-1">
                {alerts.filter((a) => a.severity === 'medium').length}
              </p>
            </div>
            <div className="p-3 bg-yellow-100 rounded-lg">
              <AlertTriangle className="text-yellow-600" size={24} />
            </div>
          </div>
        </Card>

        <Card className="bg-blue-50 border-blue-200">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-sm text-blue-700 font-medium">Low</p>
              <p className="text-3xl font-bold text-blue-900 mt-1">
                {alerts.filter((a) => a.severity === 'low').length}
              </p>
            </div>
            <div className="p-3 bg-blue-100 rounded-lg">
              <AlertTriangle className="text-blue-600" size={24} />
            </div>
          </div>
        </Card>
      </div>

      {/* Filters and Search */}
      <Card>
        <div className="flex flex-col md:flex-row gap-4">
          {/* Search */}
          <div className="flex-1">
            <div className="relative">
              <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 text-gray-400" size={18} />
              <input
                type="text"
                placeholder="Search faults by title, description, or branch..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className="w-full pl-10 pr-4 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-500"
              />
            </div>
          </div>

          {/* Severity Filter */}
          <div className="flex items-center space-x-2">
            <Filter size={18} className="text-gray-600" />
            <select
              value={selectedSeverity}
              onChange={(e) => setSelectedSeverity(e.target.value as FaultSeverity | 'all')}
              className="px-3 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-500"
            >
              <option value="all">All Severities</option>
              <option value="critical">Critical</option>
              <option value="high">High</option>
              <option value="medium">Medium</option>
              <option value="low">Low</option>
            </select>
          </div>

          {/* Status Filter */}
          <div>
            <select
              value={selectedStatus}
              onChange={(e) => setSelectedStatus(e.target.value as FaultStatus | 'all')}
              className="px-3 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-500"
            >
              <option value="all">All Statuses</option>
              <option value="active">Active</option>
              <option value="investigating">Investigating</option>
              <option value="acknowledged">Acknowledged</option>
              <option value="resolved">Resolved</option>
            </select>
          </div>
        </div>
      </Card>

      {/* Results Count */}
      <div className="flex items-center justify-between">
        <p className="text-sm text-gray-600">
          Showing <strong>{filteredAlerts.length}</strong> of <strong>{alerts.length}</strong> faults
        </p>
      </div>

      {/* Alerts Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-2 xl:grid-cols-3 gap-6">
        {filteredAlerts.map((alert) => (
          <FaultAlertCard 
            key={alert.id} 
            alert={alert}
            onClick={() => console.log('Alert selected:', alert.id)}
          />
        ))}
      </div>

      {filteredAlerts.length === 0 && (
        <Card>
          <div className="text-center py-12">
            <AlertTriangle size={48} className="text-gray-400 mx-auto mb-3" />
            <p className="text-gray-600">No faults match your filters</p>
            <p className="text-sm text-gray-500 mt-1">Try adjusting your search criteria</p>
          </div>
        </Card>
      )}
    </div>
  );
};
