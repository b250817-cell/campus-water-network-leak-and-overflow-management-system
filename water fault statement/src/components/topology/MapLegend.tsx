import React from 'react';

export const MapLegend: React.FC = () => {
  const legendItems = [
    { label: 'Healthy', color: '#10b981' },
    { label: 'Faulty', color: '#ef4444' },
    { label: 'Warning', color: '#f59e0b' },
    { label: 'Isolated', color: '#6b7280' },
    { label: 'Critical', color: '#dc2626' },
  ];

  return (
    <div className="bg-white rounded-lg shadow-lg p-4 border border-gray-200">
      <h3 className="text-sm font-semibold text-gray-800 mb-3">Network Status</h3>
      <div className="space-y-2">
        {legendItems.map((item) => (
          <div key={item.label} className="flex items-center space-x-2">
            <div
              className="w-4 h-4 rounded-full border-2 border-white shadow"
              style={{ backgroundColor: item.color }}
            />
            <span className="text-xs text-gray-700">{item.label}</span>
          </div>
        ))}
      </div>
      <div className="mt-4 pt-3 border-t border-gray-200">
        <div className="flex items-center space-x-2">
          <span className="text-red-500 text-sm">⚠️</span>
          <span className="text-xs text-gray-700">Critical Facility</span>
        </div>
      </div>
    </div>
  );
};
