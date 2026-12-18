import { Controller, Get, ServiceUnavailableException } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { HouseService } from './house/house.service';
import { IndexerService } from './indexer/indexer.service';

@Controller()
export class StatusController {
  constructor(
    private readonly dataSource: DataSource,
    private readonly indexer: IndexerService,
    private readonly house: HouseService,
  ) {}

  @Get('health')
  async health() {
    try {
      await this.dataSource.query('SELECT 1');
    } catch {
      throw new ServiceUnavailableException({ status: 'error', database: 'down' });
    }

    const { lastIndexedBlock, chainHead } = this.indexer.status();
    return {
      status: 'ok',
      database: 'up',
      indexer: {
        lastIndexedBlock,
        chainHead,
        lag: lastIndexedBlock !== null && chainHead !== null ? chainHead - lastIndexedBlock : null,
      },
    };
  }

  @Get('house')
  houseStatus() {
    return this.house.status();
  }
}
