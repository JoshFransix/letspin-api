import { ConnectedSocket, MessageBody, SubscribeMessage, WebSocketGateway, WebSocketServer } from '@nestjs/websockets';
import type { Namespace, Socket } from 'socket.io';
import type { RoomView } from '../game/views';

const LOBBY = 'lobby';
const roomChannel = (id: string) => `room:${id}`;
const isRoomId = (value: unknown): value is string => typeof value === 'string' && /^\d{1,20}$/.test(value);

@WebSocketGateway({ namespace: '/live' })
export class LiveGateway {
  @WebSocketServer()
  private readonly server!: Namespace;

  @SubscribeMessage('lobby:watch')
  watchLobby(@ConnectedSocket() client: Socket) {
    void client.join(LOBBY);
  }

  @SubscribeMessage('room:watch')
  watchRoom(@ConnectedSocket() client: Socket, @MessageBody() roomId: unknown) {
    if (isRoomId(roomId)) void client.join(roomChannel(roomId));
  }

  @SubscribeMessage('room:unwatch')
  unwatchRoom(@ConnectedSocket() client: Socket, @MessageBody() roomId: unknown) {
    if (isRoomId(roomId)) void client.leave(roomChannel(roomId));
  }

  publishRoom(room: RoomView) {
    this.server.to(LOBBY).to(roomChannel(room.id)).emit('room', room);
  }
}
