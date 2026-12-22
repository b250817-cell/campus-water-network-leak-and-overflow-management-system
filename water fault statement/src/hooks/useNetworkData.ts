import { useState, useEffect, useCallback } from 'react';
import { NetworkTopology, ReservoirData, ValveData } from '../types/network';
import { apiService } from '../services/api';
import { socketService } from '../services/socket';

export const useNetworkData = (campusId: string) => {
  const [topology, setTopology] = useState<NetworkTopology | null>(null);
  const [reservoirs, setReservoirs] = useState<ReservoirData[]>([]);
  const [valves, setValves] = useState<ValveData[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const fetchData = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);

      const [topologyData, reservoirData, valveData] = await Promise.all([
        apiService.getNetworkTopology(campusId),
        apiService.getReservoirs(campusId),
        apiService.getValves(campusId),
      ]);

      setTopology(topologyData);
      setReservoirs(reservoirData);
      setValves(valveData);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to fetch network data');
      console.error('Error fetching network data:', err);
    } finally {
      setLoading(false);
    }
  }, [campusId]);

  useEffect(() => {
    fetchData();

    const handleNetworkUpdate = () => {
      fetchData();
    };

    const handleValveUpdate = (data: { valveId: string; status: 'open' | 'closed' | 'partial'; position: number }) => {
      setValves((prev) =>
        prev.map((valve) =>
          valve.id === data.valveId
            ? { ...valve, status: data.status, position: data.position }
            : valve
        )
      );
    };

    socketService.on('network:update', handleNetworkUpdate);
    socketService.on('valve:update', handleValveUpdate);

    return () => {
      socketService.off('network:update', handleNetworkUpdate);
      socketService.off('valve:update', handleValveUpdate);
    };
  }, [campusId, fetchData]);

  return {
    topology,
    reservoirs,
    valves,
    loading,
    error,
    refetch: fetchData,
  };
};
