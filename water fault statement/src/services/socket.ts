import { io, Socket } from 'socket.io-client';
import { FaultAlert } from '../types/fault';

const WS_URL = import.meta.env.VITE_WS_URL || 'ws://localhost:5000';
const isDemoMode = import.meta.env.VITE_DEMO_MODE === 'true';

export type SocketEvent =
  | 'network:update'
  | 'fault:detected'
  | 'pressure:update'
  | 'valve:update'
  | 'simulation:update';

type ValveUpdatePayload = {
  valveId: string;
  status: 'open' | 'closed' | 'partial';
  position: number;
};

export type SocketPayloadMap = {
  'network:update': void;
  'fault:detected': FaultAlert;
  'pressure:update': { nodeId: string; pressure: number; status: string };
  'valve:update': ValveUpdatePayload;
  'simulation:update': Record<string, unknown>;
};

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type SocketCallback = (data: any) => void;

class SocketService {
  private socket: Socket | null = null;
  private isConnected = false;

  connect(): void {
    if (isDemoMode) return;
    if (this.socket?.connected) return;

    try {
      this.socket = io(WS_URL, {
        transports: ['websocket'],
        reconnection: true,
        reconnectionDelay: 1000,
        reconnectionAttempts: 5,
      });

      this.socket.on('connect', () => {
        this.isConnected = true;
      });

      this.socket.on('disconnect', () => {
        this.isConnected = false;
      });

      this.socket.on('connect_error', (error) => {
        console.warn('WebSocket connection error:', error.message);
      });
    } catch (error) {
      console.error('Failed to initialize WebSocket:', error);
    }
  }

  disconnect(): void {
    if (this.socket) {
      this.socket.disconnect();
      this.socket = null;
      this.isConnected = false;
    }
  }

  on(event: SocketEvent, callback: SocketCallback): void {
    if (isDemoMode) return;
    if (!this.socket) return;
    this.socket.on(event, callback);
  }

  off(event: SocketEvent, callback?: SocketCallback): void {
    if (isDemoMode) return;
    if (!this.socket) return;
    if (callback) {
      this.socket.off(event, callback);
    } else {
      this.socket.off(event);
    }
  }

  getConnectionStatus(): boolean {
    if (isDemoMode) return false;
    return this.isConnected;
  }
}

export const socketService = new SocketService();
export default socketService;
