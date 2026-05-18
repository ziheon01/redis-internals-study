# Redis 내부 원리 검증 스터디

Redis의 메모리 파편화(Memory Fragmentation)와 파이프라이닝(Pipelining) 성능을 직접 실험으로 검증하는 스터디 프로젝트.

## 기본 룰셋

### 언어
- 모든 설명, 코드 주석, 커밋 메시지는 **한국어**로 작성한다.
- Claude와의 대화도 한국어로 진행한다.

### 기술 스택
- **런타임**: Node.js 20 LTS
- **언어**: TypeScript (`strict: true` 필수)
- **Redis 클라이언트**: `ioredis`
- **인프라**: Docker Compose (Redis 단일 서버)

### 코드 스타일
- 주석은 WHY(이유)만 작성한다. WHAT(동작 설명)은 금지.
- 불필요한 추상화를 만들지 않는다. 실험 코드는 단순하게 유지한다.
- 각 실험 스크립트는 독립적으로 실행 가능해야 한다.

### Redis 연결
- 기본: `localhost:6379`
- 환경변수 `REDIS_URL`로 오버라이드 가능

## 실험 목록

| 실험 | 파일 | 목적 |
|------|------|------|
| 메모리 파편화 | `src/experiments/memory-fragmentation.ts` | 삽입→삭제→재삽입 사이클에서 파편화율 변화 관찰 |
| 파이프라이닝 성능 | `src/experiments/pipelining-perf.ts` | Sequential vs Pipeline 처리량 비교 |

## 실행 방법

```bash
# Redis 서버 시작
docker compose up -d

# 실험 실행
npx tsx src/experiments/memory-fragmentation.ts
npx tsx src/experiments/pipelining-perf.ts
```
