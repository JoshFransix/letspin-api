import { BadRequestException, Controller, DefaultValuePipe, Get, Param, ParseIntPipe, PipeTransform, Query } from '@nestjs/common';
import { GameService } from './game.service';

class AddressPipe implements PipeTransform<string, string> {
  transform(value: string) {
    if (!/^0x[0-9a-fA-F]{40}$/.test(value)) throw new BadRequestException('Expected a wallet address');
    return value.toLowerCase();
  }
}

class RoomIdPipe implements PipeTransform<string, string> {
  transform(value: string) {
    if (!/^\d{1,20}$/.test(value)) throw new BadRequestException('Expected a numeric room id');
    return value;
  }
}

const clamp = (value: number, max: number) => Math.min(Math.max(value, 1), max);

@Controller()
export class GameController {
  constructor(private readonly game: GameService) {}

  @Get('lobby')
  lobby() {
    return this.game.lobby();
  }

  @Get('rooms/recent')
  recent(@Query('limit', new DefaultValuePipe(20), ParseIntPipe) limit: number) {
    return this.game.recent(clamp(limit, 50));
  }

  @Get('rooms/:id')
  room(@Param('id', RoomIdPipe) id: string) {
    return this.game.room(id);
  }

  @Get('players/:address')
  player(@Param('address', AddressPipe) address: string, @Query('limit', new DefaultValuePipe(20), ParseIntPipe) limit: number) {
    return this.game.player(address, clamp(limit, 50));
  }

  @Get('leaderboard')
  leaderboard(@Query('limit', new DefaultValuePipe(20), ParseIntPipe) limit: number) {
    return this.game.leaderboard(clamp(limit, 100));
  }
}
