import {
  OnGatewayConnection,
  OnGatewayDisconnect,
  WebSocketGateway,
  WebSocketServer,
} from '@nestjs/websockets';
import { OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { Server, Socket } from 'socket.io';
import { StreamService } from './stream.service';

@WebSocketGateway({
  namespace: '/listeners',
  transports: ['websocket'],
  cors: {
    origin: true,
  },
})
export class ListenersGateway
  implements
    OnGatewayConnection,
    OnGatewayDisconnect,
    OnModuleInit,
    OnModuleDestroy
{
  @WebSocketServer()
  private server!: Server;

  private unsubscribe?: () => void;

  constructor(private readonly streamService: StreamService) {}

  onModuleInit(): void {
    this.unsubscribe = this.streamService.onListenersChange((count) => {
      this.emitCount(count);
    });
  }

  onModuleDestroy(): void {
    this.unsubscribe?.();
  }

  handleConnection(client: Socket): void {
    client.emit('listeners:count', {
      count: this.streamService.getListenersCount(),
    });
  }

  handleDisconnect(): void {
    // No-op. Streaming requests are the source of truth for listener counting.
  }

  private emitCount(count: number): void {
    if (!this.server) {
      return;
    }

    this.server.emit('listeners:count', { count });
  }
}
