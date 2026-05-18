import { performance } from 'perf_hooks';
import { redis } from '../client.js';

const TOTAL_OPS = 10_000;
// 실제 워크로드에 가까운 크기의 값으로 네트워크 전송 비용을 포함해 측정
const VALUE = 'v'.repeat(256);

interface Result {
  label: string;
  batchSize: number | '없음';
  elapsedMs: number;
  opsPerSec: number;
}

// 방식 1: 명령어마다 await - 매 SET마다 RTT(왕복 시간)가 순차적으로 발생
async function runSequential(): Promise<Result> {
  const start = performance.now();
  for (let i = 0; i < TOTAL_OPS; i++) {
    await redis.set(`perf:seq:${i}`, VALUE);
  }
  const elapsed = performance.now() - start;
  return {
    label: '순차 처리',
    batchSize: '없음',
    elapsedMs: Math.round(elapsed),
    opsPerSec: Math.round((TOTAL_OPS / elapsed) * 1_000),
  };
}

// 방식 2: batch=100 파이프라인 - 100개 명령어를 하나의 TCP 패킷에 담아 1 RTT로 처리
async function runPipeline(batchSize: number, prefix: string): Promise<Result> {
  const start = performance.now();
  for (let i = 0; i < TOTAL_OPS; i += batchSize) {
    const pipe = redis.pipeline();
    const end = Math.min(i + batchSize, TOTAL_OPS);
    for (let j = i; j < end; j++) {
      pipe.set(`perf:${prefix}:${j}`, VALUE);
    }
    await pipe.exec();
  }
  const elapsed = performance.now() - start;
  return {
    label: `파이프라인`,
    batchSize,
    elapsedMs: Math.round(elapsed),
    opsPerSec: Math.round((TOTAL_OPS / elapsed) * 1_000),
  };
}

function printTable(results: Result[]): void {
  const baseMs = results[0].elapsedMs;
  const W = 64;
  const eq = '═'.repeat(W);
  const dash = '─'.repeat(W);

  console.log(`\n${eq}`);
  console.log('  파이프라이닝 성능 비교 결과');
  console.log(`  총 명령어: ${TOTAL_OPS.toLocaleString()}개 SET  |  값 크기: 256B`);
  console.log(eq);
  console.log(
    `  ${'방식'.padEnd(12)}  ${'배치 크기'.padStart(8)}  ${'소요시간'.padStart(10)}  ${'ops/sec'.padStart(10)}  ${'기준 대비'.padStart(8)}`
  );
  console.log(dash);

  for (const r of results) {
    const batch = String(r.batchSize).padStart(8);
    const ms = `${r.elapsedMs.toLocaleString()}ms`.padStart(10);
    const ops = r.opsPerSec.toLocaleString().padStart(10);
    const speedup = `${(baseMs / r.elapsedMs).toFixed(1)}x`.padStart(8);
    console.log(`  ${r.label.padEnd(12)}  ${batch}  ${ms}  ${ops}  ${speedup}`);
  }

  console.log(eq);

  // 파이프라인이 RTT를 줄이는 원리를 수치로 보여주기 위한 RTT 횟수 비교
  console.log('  RTT(왕복) 횟수 비교');
  console.log(dash);
  for (const r of results) {
    const rtt = r.batchSize === '없음' ? TOTAL_OPS : Math.ceil(TOTAL_OPS / (r.batchSize as number));
    const bar = '▪'.repeat(Math.ceil(rtt / 100));
    console.log(`  ${r.label.padEnd(12)} (batch=${String(r.batchSize).padStart(5)}): RTT ${rtt.toLocaleString().padStart(6)}회  ${bar}`);
  }
  console.log(eq);
}

async function main(): Promise<void> {
  const W = 64;
  console.log('═'.repeat(W));
  console.log('  Redis 파이프라이닝 성능 비교 실험');
  console.log('═'.repeat(W));

  // 이전 실험 데이터 및 캐시 영향 제거
  await redis.flushall();
  console.log('  환경 초기화 완료 (flushall)\n');

  console.log('  [1/3] 순차 처리 측정 중...');
  const r1 = await runSequential();
  console.log(`        완료 → ${r1.elapsedMs.toLocaleString()} ms`);

  console.log('  [2/3] 파이프라인 (batch=100) 측정 중...');
  const r2 = await runPipeline(100, 'p100');
  console.log(`        완료 → ${r2.elapsedMs.toLocaleString()} ms`);

  console.log('  [3/3] 파이프라인 (batch=1000) 측정 중...');
  const r3 = await runPipeline(1_000, 'p1000');
  console.log(`        완료 → ${r3.elapsedMs.toLocaleString()} ms`);

  printTable([r1, r2, r3]);

  redis.disconnect();
}

main().catch(err => {
  console.error('실험 실패:', err);
  redis.disconnect();
  process.exit(1);
});
