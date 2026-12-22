import React, { useState, useEffect } from 'react';
import { Outlet } from 'react-router-dom';
import { Sidebar } from './Sidebar';
import { TopNav } from './TopNav';
import { Campus } from '../../types/dashboard';
import { apiService } from '../../services/api';

export const MainLayout: React.FC = () => {
  const [campuses, setCampuses] = useState<Campus[]>([]);
  const [selectedCampus, setSelectedCampus] = useState<Campus | null>(null);

  useEffect(() => {
    const loadCampuses = async () => {
      const data = await apiService.getCampuses();
      setCampuses(data);
      if (data.length > 0) {
        setSelectedCampus(data[0]);
      }
    };

    loadCampuses();
  }, []);

  if (!selectedCampus) {
    return (
      <div className="flex items-center justify-center h-screen">
        <div className="text-center">
          <div className="animate-spin h-12 w-12 border-4 border-teal-600 border-t-transparent rounded-full mx-auto"></div>
          <p className="mt-4 text-gray-600">Loading campus data...</p>
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-screen bg-gray-50">
      <Sidebar />
      <div className="flex-1 ml-64">
        <TopNav
          selectedCampus={selectedCampus}
          campuses={campuses}
          onCampusChange={setSelectedCampus}
        />
        <main className="pt-16 h-full overflow-auto">
          <div className="p-6">
            <Outlet context={{ selectedCampus }} />
          </div>
        </main>
      </div>
    </div>
  );
};
