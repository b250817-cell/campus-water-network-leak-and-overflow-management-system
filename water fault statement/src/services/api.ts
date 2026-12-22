import axios, { AxiosInstance } from 'axios';
import { NetworkTopology, ReservoirData, ValveData, SimulationResult } from '../types/network';
import { FaultAlert } from '../types/fault';
import { DashboardStats, Campus } from '../types/dashboard';
import {
  mockNetworkTopology,
  mockFaultAlerts,
  mockDashboardStats,
  mockReservoirs,
  mockValves,
  mockCampuses,
} from './mockData';

const isDemoMode = import.meta.env.VITE_DEMO_MODE === 'true';
const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || 'http://localhost:5000';

class ApiService {
  private client: AxiosInstance;

  constructor() {
    this.client = axios.create({
      baseURL: API_BASE_URL,
      timeout: 10000,
      headers: {
        'Content-Type': 'application/json',
      },
    });
  }

  // Network topology
  async getNetworkTopology(campusId: string): Promise<NetworkTopology> {
    if (isDemoMode) {
      return Promise.resolve(mockNetworkTopology);
    }

    try {
      const response = await this.client.get<NetworkTopology>(`/api/network/topology`, {
        params: { campusId },
      });
      return response.data;
    } catch (error) {
      console.warn('API unavailable, using demo data:', error);
      return mockNetworkTopology;
    }
  }

  // Dashboard statistics
  async getDashboardStats(campusId: string): Promise<DashboardStats> {
    if (isDemoMode) {
      return Promise.resolve(mockDashboardStats);
    }

    try {
      const response = await this.client.get<DashboardStats>(`/api/dashboard/stats`, {
        params: { campusId },
      });
      return response.data;
    } catch (error) {
      console.warn('API unavailable, using demo data:', error);
      return mockDashboardStats;
    }
  }

  // Fault alerts
  async getFaultAlerts(campusId: string): Promise<FaultAlert[]> {
    if (isDemoMode) {
      return Promise.resolve(mockFaultAlerts);
    }

    try {
      const response = await this.client.get<FaultAlert[]>(`/api/faults`, {
        params: { campusId },
      });
      return response.data;
    } catch (error) {
      console.warn('API unavailable, using demo data:', error);
      return mockFaultAlerts;
    }
  }

  // Reservoirs
  async getReservoirs(campusId: string): Promise<ReservoirData[]> {
    if (isDemoMode) {
      return Promise.resolve(mockReservoirs);
    }

    try {
      const response = await this.client.get<ReservoirData[]>(`/api/reservoirs`, {
        params: { campusId },
      });
      return response.data;
    } catch (error) {
      console.warn('API unavailable, using demo data:', error);
      return mockReservoirs;
    }
  }

  // Valves
  async getValves(campusId: string): Promise<ValveData[]> {
    if (isDemoMode) {
      return Promise.resolve(mockValves);
    }

    try {
      const response = await this.client.get<ValveData[]>(`/api/valves`, {
        params: { campusId },
      });
      return response.data;
    } catch (error) {
      console.warn('API unavailable, using demo data:', error);
      return mockValves;
    }
  }

  // Campuses
  async getCampuses(): Promise<Campus[]> {
    if (isDemoMode) {
      return Promise.resolve(mockCampuses);
    }

    try {
      const response = await this.client.get<Campus[]>(`/api/campuses`);
      return response.data;
    } catch (error) {
      console.warn('API unavailable, using demo data:', error);
      return mockCampuses;
    }
  }

  // Valve isolation simulation
  async simulateValveIsolation(valveId: string, campusId: string): Promise<SimulationResult> {
    if (isDemoMode) {
      return this.getMockSimulation(valveId);
    }

    try {
      const response = await this.client.post<SimulationResult>(`/api/simulate/isolation`, {
        valveId,
        campusId,
      });
      return response.data;
    } catch (error) {
      console.warn('API unavailable, using demo simulation:', error);
      return this.getMockSimulation(valveId);
    }
  }

  // Mock simulation for demo mode
  private getMockSimulation(valveId: string): SimulationResult {
    const simulations: Record<string, SimulationResult> = {
      'valve-4': {
        valveId: 'valve-4',
        isolatedPipelines: ['pipe-010', 'pipe-015', 'pipe-016', 'pipe-017', 'pipe-018'],
        affectedBuildings: [
          'building-2',
          'building-3',
          'washroom-1',
          'washroom-2',
        ],
        criticalBuildingsAtRisk: ['building-2', 'building-3'],
        warnings: [
          'Chemistry Laboratory will lose water supply - CRITICAL FACILITY',
          'Physics Laboratory will experience reduced pressure',
          'Two washroom facilities will be isolated',
        ],
        estimatedPressureDrops: [
          { nodeId: 'building-2', pressure: 0 },
          { nodeId: 'building-3', pressure: 0 },
          { nodeId: 'washroom-1', pressure: 0 },
          { nodeId: 'washroom-2', pressure: 0 },
        ],
      },
      'valve-2': {
        valveId: 'valve-2',
        isolatedPipelines: ['pipe-006', 'pipe-009', 'pipe-010', 'pipe-015', 'pipe-016', 'pipe-017', 'pipe-018'],
        affectedBuildings: [
          'building-2',
          'building-3',
          'building-5',
          'washroom-1',
          'washroom-2',
        ],
        criticalBuildingsAtRisk: ['building-2', 'building-3'],
        warnings: [
          'Chemistry Laboratory will lose water supply - CRITICAL FACILITY',
          'Physics Laboratory will lose water supply - CRITICAL FACILITY',
          'Administration Block will be affected',
          'Large section of East Wing will be isolated',
        ],
        estimatedPressureDrops: [
          { nodeId: 'building-2', pressure: 0 },
          { nodeId: 'building-3', pressure: 0 },
          { nodeId: 'building-5', pressure: 1.2 },
          { nodeId: 'washroom-1', pressure: 0 },
          { nodeId: 'washroom-2', pressure: 0 },
        ],
      },
      'valve-3': {
        valveId: 'valve-3',
        isolatedPipelines: ['pipe-008', 'pipe-011', 'pipe-014', 'pipe-019', 'pipe-020'],
        affectedBuildings: [
          'building-1',
          'building-6',
          'washroom-3',
        ],
        criticalBuildingsAtRisk: ['building-1', 'building-6'],
        warnings: [
          'Engineering & Technology Block will lose water supply - CRITICAL FACILITY',
          'Medical Sciences Block will lose water supply - CRITICAL FACILITY',
          'Affects high-occupancy buildings (1270+ people)',
        ],
        estimatedPressureDrops: [
          { nodeId: 'building-1', pressure: 0 },
          { nodeId: 'building-6', pressure: 0 },
          { nodeId: 'washroom-3', pressure: 0 },
        ],
      },
    };

    return (
      simulations[valveId] || {
        valveId,
        isolatedPipelines: [],
        affectedBuildings: [],
        criticalBuildingsAtRisk: [],
        warnings: [],
        estimatedPressureDrops: [],
      }
    );
  }
}

export const apiService = new ApiService();
export default apiService;
