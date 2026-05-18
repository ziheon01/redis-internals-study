import { redis } from '../client.js';
import { getMemoryMetrics, type MemoryMetrics } from '../utils/metrics.js';

const TOTAL_KEYS = 500_000;
const BATCH = 5_000;
// 512B → 2KB: jemalloc의 서로 다른 size class에 배치되므로 해제된 슬롯을 재사용 못함
const SMALL_VALUE = 'x'.repeat(512);
const LARGE_VALUE = 'y'.repeat(2_048);

function printMetrics(label: string, m: MemoryMetrics): void {
  const line = '─'.repeat(52);
  console.log(`\n${line}`);
  console.log(`  ${label}`);
  console.log(line);
  console.log(`  used_memory             : ${m.usedMemoryHuman.padStart(10)}`);
  console.log(`  used_memory_rss         : ${m.usedMemoryRssHuman.padStart(10)}`);
  console.log(`  mem_fragmentation_ratio : ${m.fragRatio.toFixed(4)}`);
}

function progress(current: number, total: number): void {
  process.stdout.write(`\r  진행: ${current.toLocaleString().padStart(9)} / ${total.toLocaleString()}`);
}

// 단계 1: 모든 키에 512B 값 삽입
async function step1Insert(): Promise<void> {
  console.log(`\n▶ 단계 1: ${TOTAL_KEYS.toLocaleString()}개 키 삽입 (512B)`);
  for (let i = 0; i < TOTAL_KEYS; i += BATCH) {
    const pipe = redis.pipeline();
    const end = Math.min(i + BATCH, TOTAL_KEYS);
    for (let j = i; j < end; j++) {
      pipe.set(`frag:${j}`, SMALL_VALUE);
    }
    await pipe.exec();
    if (Math.floor(i / BATCH) % 10 === 0) progress(i + BATCH, TOTAL_KEYS);
  }
  progress(TOTAL_KEYS, TOTAL_KEYS);
  process.stdout.write(' 완료\n');
}

// 단계 2: 짝수 인덱스 키 삭제 → 메모리에 구멍(hole)을 만들어 파편화 유도
async function step2DeleteEven(): Promise<void> {
  console.log(`\n▶ 단계 2: 짝수 키 ${(TOTAL_KEYS / 2).toLocaleString()}개 삭제`);
  for (let i = 0; i < TOTAL_KEYS; i += BATCH) {
    const pipe = redis.pipeline();
    const end = Math.min(i + BATCH, TOTAL_KEYS);
    for (let j = i; j < end; j++) {
      if (j % 2 === 0) pipe.del(`frag:${j}`);
    }
    await pipe.exec();
    if (Math.floor(i / BATCH) % 10 === 0) progress(i + BATCH, TOTAL_KEYS);
  }
  progress(TOTAL_KEYS, TOTAL_KEYS);
  process.stdout.write(' 완료\n');
}

// 단계 3: 삭제된 슬롯에 4배 큰 값(2KB) 재삽입 → 512B 슬롯을 재사용할 수 없어 파편화 심화
async function step3Reinsert(): Promise<void> {
  console.log(`\n▶ 단계 3: 짝수 키 재삽입 (2KB, 기존의 4배 크기)`);
  for (let i = 0; i < TOTAL_KEYS; i += BATCH) {
    const pipe = redis.pipeline();
    const end = Math.min(i + BATCH, TOTAL_KEYS);
    for (let j = i; j < end; j++) {
      if (j % 2 === 0) pipe.set(`frag:${j}`, LARGE_VALUE);
    }
    await pipe.exec();
    if (Math.floor(i / BATCH) % 10 === 0) progress(i + BATCH, TOTAL_KEYS);
  }
  progress(TOTAL_KEYS, TOTAL_KEYS);
  process.stdout.write(' 완료\n');
}

// 단계 4: MEMORY PURGE → jemalloc에 OS로 미사용 페이지 반환 요청
async function step4Purge(): Promise<void> {
  console.log('\n▶ 단계 4: MEMORY PURGE 실행');
  await (redis as any).memory('PURGE');
  // 반환 처리가 비동기적으로 일어나므로 잠시 대기
  await new Promise(r => setTimeout(r, 2_000));
}

function printSummary(results: [string, MemoryMetrics][]): void {
  const divider = '═'.repeat(52);
  console.log(`\n${divider}`);
  console.log('  파편화율(mem_fragmentation_ratio) 변화 요약');
  console.log(divider);
  for (const [label, m] of results) {
    const bars = '█'.repeat(Math.min(Math.round(m.fragRatio * 10), 40));
    console.log(`  ${label}: ${m.fragRatio.toFixed(4)}  ${bars}`);
  }
  console.log(divider);
}

async function main(): Promise<void> {
  const divider = '═'.repeat(52);
  console.log(divider);
  console.log('  Redis 메모리 파편화 실험');
  console.log(`  총 키 수: ${TOTAL_KEYS.toLocaleString()}  |  배치 크기: ${BATCH.toLocaleString()}`);
  console.log(divider);

  // 이전 실험 데이터를 지워 깨끗한 베이스라인 확보
  await redis.flushall();

  const m0 = await getMemoryMetrics(redis);
  printMetrics('[0] 초기 상태 (베이스라인)', m0);

  await step1Insert();
  const m1 = await getMemoryMetrics(redis);
  printMetrics('[1] 500K 키 삽입 완료', m1);

  await step2DeleteEven();
  const m2 = await getMemoryMetrics(redis);
  printMetrics('[2] 250K 키 삭제 완료', m2);

  await step3Reinsert();
  const m3 = await getMemoryMetrics(redis);
  printMetrics('[3] 250K 키 재삽입 완료 (2KB)', m3);

  await step4Purge();
  const m4 = await getMemoryMetrics(redis);
  printMetrics('[4] MEMORY PURGE 완료', m4);

  printSummary([
    ['[0] 베이스라인 ', m0],
    ['[1] 삽입 후    ', m1],
    ['[2] 삭제 후    ', m2],
    ['[3] 재삽입 후  ', m3],
    ['[4] PURGE 후   ', m4],
  ]);

  redis.disconnect();
}

main().catch(err => {
  console.error('실험 실패:', err);
  redis.disconnect();
  process.exit(1);
});
