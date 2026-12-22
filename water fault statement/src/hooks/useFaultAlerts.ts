import { useState, useEffect, useCallback } from 'react';
import { FaultAlert } from '../types/fault';
import { apiService } from '../services/api';
import { socketService } from '../services/socket';

export const useFaultAlerts = (campusId: string) => {
  const [alerts, setAlerts] = useState<FaultAlert[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const fetchAlerts = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);
      const data = await apiService.getFaultAlerts(campusId);
      setAlerts(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to fetch fault alerts');
      console.error('Error fetching fault alerts:', err);
    } finally {
      setLoading(false);
    }
  }, [campusId]);

  useEffect(() => {
    fetchAlerts();

    const handleFaultDetected = (data: FaultAlert) => {
      setAlerts((prev) => [data, ...prev]);
    };

    socketService.on('fault:detected', handleFaultDetected);

    return () => {
      socketService.off('fault:detected', handleFaultDetected);
    };
  }, [campusId, fetchAlerts]);

  const filterAlerts = useCallback(
    (severity?: string, status?: string) => {
      return alerts.filter((alert) => {
        if (severity && alert.severity !== severity) return false;
        if (status && alert.status !== status) return false;
        return true;
      });
    },
    [alerts]
  );

  return {
    alerts,
    loading,
    error,
    refetch: fetchAlerts,
    filterAlerts,
  };
};
