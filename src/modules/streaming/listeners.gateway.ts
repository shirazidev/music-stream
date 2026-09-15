import {
  OnGatewayConnection,
  OnGatewayDisconnect,
  WebSocketGateway,
  WebSocketServer,
} from '@nestjs/websockets';
import { OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { Server, Socket } from 'socket.io';
import { StreamService } from './stream.service.js';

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

  // Track active clientIds. Map from clientId to number of active sockets (tabs) open by that client.
  private activeClients = new Map<string, number>();

  constructor(private readonly streamService: StreamService) {}

  onModuleInit(): void {
    // No-op
  }

  onModuleDestroy(): void {
    // No-op
  }

  handleConnection(client: Socket): void {
    const clientId = this.getClientId(client);
    const count = this.activeClients.get(clientId) ?? 0;
    this.activeClients.set(clientId, count + 1);
    this.streamService.updateListenersCount(this.activeClients.size);

    this.emitCount();
  }

  handleDisconnect(client: Socket): void {
    const clientId = this.getClientId(client);
    const count = this.activeClients.get(clientId);

    if (count) {
      if (count <= 1) {
        this.activeClients.delete(clientId);
      } else {
        this.activeClients.set(clientId, count - 1);
      }
      this.streamService.updateListenersCount(this.activeClients.size);
    }

    this.emitCount();
  }

  private getClientId(client: Socket): string {
    const rawId = client.handshake.query.clientId;
    return typeof rawId === 'string' ? rawId : client.id;
  }

  private emitCount(): void {
    if (!this.server) {
      return;
    }

    this.server.emit('listeners:count', { count: this.activeClients.size });
  }
}
