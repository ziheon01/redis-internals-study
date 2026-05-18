import type { Redis } from 'ioredis';

export interface MemoryMetrics {
  usedMemory: number;
  usedMemoryRss: number;
  fragRatio: number;
  usedMemoryHuman: string;
  usedMemoryRssHuman: string;
}

function parseField(info: string, key: string): string {
  return info.match(new RegExp(`^${key}:(.+)$`, 'm'))?.[1].trim() ?? '0';
}

export async function getMemoryMetrics(client: Redis): Promise<MemoryMetrics> {
  const info = await client.info('memory');
  return {
    usedMemory: parseInt(parseField(info, 'used_memory')),
    usedMemoryRss: parseInt(parseField(info, 'used_memory_rss')),
    fragRatio: parseFloat(parseField(info, 'mem_fragmentation_ratio')),
    usedMemoryHuman: parseField(info, 'used_memory_human'),
    usedMemoryRssHuman: parseField(info, 'used_memory_rss_human'),
  };
}
