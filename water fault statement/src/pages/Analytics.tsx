import React from 'react';
import { useOutletContext } from 'react-router-dom';
import { 
  LineChart, 
  Line, 
  BarChart, 
  Bar, 
  PieChart, 
  Pie, 
  Cell,
  XAxis, 
  YAxis, 
  CartesianGrid, 
  Tooltip, 
  Legend, 
  ResponsiveContainer 
} from 'recharts';
import { Card } from '../components/common/Card';
import { Campus } from '../types/dashboard';
import { mockPressureTrends, mockFlowTrends, mockFaultOccurrence } from '../services/mockData';
import { TrendingUp, Activity, BarChart3 } from 'lucide-react';

export const Analytics: React.FC = () => {
  const { selectedCampus } = useOutletContext<{ selectedCampus: Campus }>();

  const pipelineStatusData = [
    { name: 'Healthy', value: 15, color: '#10b981' },
    { name: 'Faulty', value: 3, color: '#ef4444' },
    { name: 'Warning', value: 2, color: '#f59e0b' },
    { name: 'Isolated', value: 1, color: '#6b7280' },
  ];

  return (
    <div className="space-y-6">
      {/* Header */}
      <div>
        <h1 className="text-2xl font-bold text-gray-900">Network Analytics & Trends</h1>
        <p className="text-gray-600 mt-1">
          Performance metrics and historical data for {selectedCampus.name}
        </p>
      </div>

      {/* Key Metrics */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
        <Card>
          <div className="flex items-center space-x-3">
            <div className="p-3 bg-blue-100 rounded-lg">
              <TrendingUp className="text-blue-600" size={24} />
            </div>
            <div>
              <p className="text-sm text-gray-600">Avg Pressure</p>
              <p className="text-2xl font-bold text-gray-900">3.2 bar</p>
              <p className="text-xs text-green-600">↑ 5% vs yesterday</p>
            </div>
          </div>
        </Card>

        <Card>
          <div className="flex items-center space-x-3">
            <div className="p-3 bg-teal-100 rounded-lg">
              <Activity className="text-teal-600" size={24} />
            </div>
            <div>
              <p className="text-sm text-gray-600">Avg Flow Rate</p>
              <p className="text-2xl font-bold text-gray-900">195 L/min</p>
              <p className="text-xs text-red-600">↓ 12% vs yesterday</p>
            </div>
          </div>
        </Card>

        <Card>
          <div className="flex items-center space-x-3">
            <div className="p-3 bg-purple-100 rounded-lg">
              <BarChart3 className="text-purple-600" size={24} />
            </div>
            <div>
              <p className="text-sm text-gray-600">Weekly Faults</p>
              <p className="text-2xl font-bold text-gray-900">15</p>
              <p className="text-xs text-orange-600">↑ 25% vs last week</p>
            </div>
          </div>
        </Card>
      </div>

      {/* Charts Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Pressure Trends */}
        <Card>
          <h3 className="text-lg font-semibold text-gray-800 mb-4">Pressure Trends (Last Hour)</h3>
          <ResponsiveContainer width="100%" height={300}>
            <LineChart data={mockPressureTrends}>
              <CartesianGrid strokeDasharray="3 3" stroke="#e5e7eb" />
              <XAxis dataKey="time" tick={{ fontSize: 12 }} />
              <YAxis tick={{ fontSize: 12 }} label={{ value: 'Pressure (bar)', angle: -90, position: 'insideLeft', fontSize: 12 }} />
              <Tooltip />
              <Legend wrapperStyle={{ fontSize: 12 }} />
              <Line type="monotone" dataKey="reservoir1" stroke="#3b82f6" strokeWidth={2} name="Reservoir 1" />
              <Line type="monotone" dataKey="reservoir2" stroke="#10b981" strokeWidth={2} name="Reservoir 2" />
              <Line type="monotone" dataKey="junction1" stroke="#f59e0b" strokeWidth={2} name="Junction 1" />
              <Line type="monotone" dataKey="junction2" stroke="#ef4444" strokeWidth={2} name="Junction 2" />
            </LineChart>
          </ResponsiveContainer>
        </Card>

        {/* Flow Trends */}
        <Card>
          <h3 className="text-lg font-semibold text-gray-800 mb-4">Flow Rate Trends (Last Hour)</h3>
          <ResponsiveContainer width="100%" height={300}>
            <LineChart data={mockFlowTrends}>
              <CartesianGrid strokeDasharray="3 3" stroke="#e5e7eb" />
              <XAxis dataKey="time" tick={{ fontSize: 12 }} />
              <YAxis tick={{ fontSize: 12 }} label={{ value: 'Flow (L/min)', angle: -90, position: 'insideLeft', fontSize: 12 }} />
              <Tooltip />
              <Legend wrapperStyle={{ fontSize: 12 }} />
              <Line type="monotone" dataKey="total" stroke="#8b5cf6" strokeWidth={2} name="Total" />
              <Line type="monotone" dataKey="mainLine" stroke="#3b82f6" strokeWidth={2} name="Main Line" />
              <Line type="monotone" dataKey="eastWing" stroke="#ef4444" strokeWidth={2} name="East Wing" />
              <Line type="monotone" dataKey="westWing" stroke="#10b981" strokeWidth={2} name="West Wing" />
            </LineChart>
          </ResponsiveContainer>
        </Card>

        {/* Fault Occurrence */}
        <Card>
          <h3 className="text-lg font-semibold text-gray-800 mb-4">Fault Occurrence (Last 7 Days)</h3>
          <ResponsiveContainer width="100%" height={300}>
            <BarChart data={mockFaultOccurrence}>
              <CartesianGrid strokeDasharray="3 3" stroke="#e5e7eb" />
              <XAxis dataKey="date" tick={{ fontSize: 12 }} />
              <YAxis tick={{ fontSize: 12 }} />
              <Tooltip />
              <Bar dataKey="faults" fill="#ef4444" name="Faults Detected" />
            </BarChart>
          </ResponsiveContainer>
        </Card>

        {/* Pipeline Status Distribution */}
        <Card>
          <h3 className="text-lg font-semibold text-gray-800 mb-4">Pipeline Status Distribution</h3>
          <ResponsiveContainer width="100%" height={300}>
            <PieChart>
              <Pie
                data={pipelineStatusData}
                cx="50%"
                cy="50%"
                labelLine={false}
                label={({ name, percent }) => `${name}: ${(percent * 100).toFixed(0)}%`}
                outerRadius={100}
                fill="#8884d8"
                dataKey="value"
              >
                {pipelineStatusData.map((entry, index) => (
                  <Cell key={`cell-${index}`} fill={entry.color} />
                ))}
              </Pie>
              <Tooltip />
            </PieChart>
          </ResponsiveContainer>
        </Card>
      </div>

      {/* Additional Info */}
      <Card>
        <div className="flex items-start space-x-3">
          <div className="p-2 bg-blue-100 rounded-lg">
            <Activity size={20} className="text-blue-600" />
          </div>
          <div>
            <h3 className="font-semibold text-gray-800 mb-2">About Analytics</h3>
            <p className="text-sm text-gray-600">
              This analytics dashboard provides real-time and historical insights into your water distribution network. 
              The data shown is a combination of live sensor readings and simulated demo data. 
              In production, all metrics would be derived from actual IoT sensors and flow meters deployed across the campus.
            </p>
          </div>
        </div>
      </Card>
    </div>
  );
};
