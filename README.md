# CDK 인프라

TypeScript를 사용한 AWS CDK 인프라입니다. 이 프로젝트는 공통 인프라와 프로젝트별 인프라를 분리하여 효율적인 리소스 관리를 제공합니다.

## 프로젝트 구조

```
├── bin/
│   ├── auth.ts               # 인증 인프라 (KMS 키 관리)
│   ├── core.ts               # 코어 인프라 (VPC, Security Groups, Base IAM, Bastion)
│   └── project.ts            # 프로젝트별 인프라 (Core import 방식)
├── lib/
│   ├── common/               # 코어 인프라 스택
│   │   ├── vpc-stack.ts      # VPC 인프라
│   │   ├── kms-stack.ts      # KMS 암호화 키
│   │   ├── security-group-stack.ts # 보안 그룹
│   │   ├── base-iam-stack.ts # 기본 IAM 역할 (Core 인프라 일부)
│   │   ├── bastion-stack.ts  # Bastion 호스트
│   │   └── core-imports.ts   # CloudFormation imports 헬퍼 (private subnet 포함)
│   ├── compute/              # 컴퓨팅 리소스
│   │   ├── ecr-stack.ts      # ECR 컨테이너 저장소
│   │   └── ecs-stack.ts      # ECS Fargate 서비스
│   ├── data/                 # 데이터 저장소
│   │   ├── rds-stack.ts      # RDS 데이터베이스
│   │   └── elasticache-stack.ts # ElastiCache Redis
│   ├── network/              # 네트워킹
│   │   └── project-alb-stack.ts     # ALB 스택 (수동 인증서 전용)
│   ├── monitor/              # 모니터링 & 로깅
│   │   └── cloudwatch-log-group-stack.ts # CloudWatch 로그
│   └── types/
│       └── environment.ts    # 환경변수 타입 정의
├── sops/                     # SOPS 암호화 관리
│   ├── .sops.yaml           # SOPS 설정
│   ├── decrypt.sh           # 복호화 스크립트
│   ├── encrypt.sh           # 암호화 스크립트
│   └── secrets/             # 암호화된 시크릿
├── .envrc                   # direnv 설정
├── .envrc.private           # AWS 자격증명 (Git 제외)
├── cdk.json                 # CDK 설정
└── package.json             # 의존성 및 스크립트
```

## 아키텍처 개요

### Auth 인프라 (최우선 배포 필요)
- **KMS**: SOPS용 암호화 키 및 공통 암호화 관리
- 다른 모든 인프라보다 먼저 배포되어야 함
- 여러 개발자가 작업할 때 키 발급 목적으로만 사용

### Core 인프라 (기반 인프라)
- **VPC**: 10.0.0.0/16 네트워크 (2개 AZ, Public/Private/Database 서브넷)
- **Security Groups**: ALB, ECS, RDS, ElastiCache, Bastion용 보안 그룹
- **Base IAM**: ECS Task Execution Role, Task Role 등 기본 IAM 역할 (구체적 권한은 각 스택에서 추가)
- **Bastion**: SSH 접근을 위한 점프 호스트
- Auth 인프라 배포 후 .env 복호화를 통해 배포

### 프로젝트별 인프라
#### Compute 리소스
- **ECR**: 컨테이너 이미지 저장소
- **ECS**: Fargate 컨테이너 오케스트레이션 (CoreImports를 통해 VPC/Subnet/Security Group 가져옴)

#### Data 리소스
- **RDS**: MariaDB 데이터베이스 (Secrets Manager로 인증 정보 관리)
- **ElastiCache**: Redis 캐시 서버

#### Network 리소스
- **ALB**: Application Load Balancer (트래픽 분산)

#### Monitoring 리소스
- **CloudWatch**: 컨테이너 로그 그룹

## 배포 흐름

### 초기 설정 (처음 한 번만)

1. **AWS 자격증명 설정**: `.envrc.private` 파일 생성
   ```bash
   echo "export AWS_ACCOUNT_ID=123456789012" >> .envrc.private
   echo "export AWS_DEFAULT_REGION=ap-northeast-2" >> .envrc.private
   echo "export AWS_ACCESS_KEY_ID=AKIA..." >> .envrc.private
   echo "export AWS_SECRET_ACCESS_KEY=..." >> .envrc.private
   direnv allow
   ```

2. **CDK Bootstrap** (최초 1회):
   ```bash
   # AWS 환경에 CDK 툴킷 설치
   npm run cdk:auth:bootstrap
   ```

3. **Auth 인프라 배포** (최우선):
   ```bash
   npm run cdk:auth:deploy
   ```
   배포 완료 후 KMS 키가 생성되고 SOPS 설정 명령어가 출력됩니다.

4. **SOPS 설정**: 
   Auth 배포 출력에서 제공된 명령어를 실행하여 `sops/.sops.yaml` 생성:
   ```bash
   # Auth 배포 출력 예시에서 제공된 명령어 실행
   echo "creation_rules:\n  - kms: arn:aws:kms:ap-northeast-2:ACCOUNT:key/KEY_ID" > sops/.sops.yaml
   ```

5. **환경변수 생성**: 
   ```bash
   # ================================
   # 최초 생성 시
   # ================================
   # .env.example 파일을 복사하여 .env 파일 생성
   cp sops/.env.example sops/.env

   # 필요한 환경변수 추가 후 암호화
   cd sops
   vi .env  # 환경변수 추가
   ./encrypt.sh  # 암호화
   # ================================

   # ================================
   # 이후 수정 시
   # ================================
   # 암호화된 파일 복호화
   cd sops
   ./decrypt.sh
   # ================================
   ```

6. **Core 인프라 배포**: 
   ```bash
   npm run cdk:core:synth
   npm run cdk:core:deploy
   ```
   배포 완료 후 다음이 생성됩니다:
   - VPC와 서브넷 (네트워크 기반)
   - Security Groups (네트워크 보안 규칙)
   - Base IAM 역할들 (다른 스택에서 권한 추가)
   - Bastion 호스트 (SSH 접근을 위한 점프 호스트)

7. **Bastion 호스트 접근**:
   ```bash
   # Bastion Stack 출력에서 제공된 명령어를 실행

   # ssm parameter store에서 private key 다운로드
   aws ssm get-parameter --name /ec2/keypair/${keyPair.keyPairId} --with-decryption --query 'Parameter.Value' --output text > ~/.ssh/${keyPair.keyPairName}.pem && chmod 400 ~/.ssh/${keyPair.keyPairName}.pem

   # Bastion 호스트에 접근
   ssh -i ~/.ssh/${keyPair.keyPairName}.pem ec2-user@${this.bastionHost.instancePublicIp}
   ```

8. **Project 인프라 배포**:
   ```bash
   npm run cdk:project:synth
   npm run cdk:project:deploy
   ```
   배포 완료 후 다음이 생성됩니다:
   - ECR 컨테이너 저장소
   - ECS Fargate 서비스
   - RDS 데이터베이스
   - ElastiCache Redis
   - Application Load Balancer
   - CloudWatch 로그

## 환경변수 관리

### AWS 자격증명 설정 (direnv)

프로젝트는 direnv를 사용하여 AWS 자격증명을 관리합니다. `.envrc.private` 파일은 Git에 추적되지 않습니다.

```bash
# .envrc 파일 (Git 추적됨)
#!/bin/bash
[ -s ".envrc.private" ] && source_env ".envrc.private"
```

### SOPS를 사용한 시크릿 관리

민감한 환경변수는 **SOPS (Secrets OPerationS)**와 KMS를 사용하여 암호화합니다:

1. **KMS 키 생성**: Auth 인프라 배포 시 자동 생성 (`npm run cdk:auth:deploy`)
2. **SOPS 설정**: 배포 후 출력된 KMS ARN으로 `sops/.sops.yaml` 구성
3. **시크릿 암호화/복호화**:

```bash
# 암호화된 파일 복호화 (.env 파일 생성)
cd sops && ./decrypt.sh

# 수정된 .env 파일 암호화
cd sops && ./encrypt.sh

# dry-run 모드 (복호화만, 루트 경로에 파일 복사 안 함)
cd sops && ./decrypt.sh --dry
```

**주의**: 초기 설정 단계는 아래 '배포 흐름 > 초기 설정' 섹션을 참조하세요.

## CDK 명령어

### Auth 인프라 (KMS) - 최우선 배포

```bash
# CDK Toolkit 설치
npm run cdk:auth:bootstrap

# Auth 인프라 템플릿 생성
npm run cdk:auth:synth

# Auth 인프라 배포 (KMS 키 생성)
npm run cdk:auth:deploy

# Auth 변경사항 확인
npm run cdk:auth:diff

# Auth 스택 목록
npm run cdk:auth:list

# Auth 인프라 제거
npm run cdk:auth:destroy
```

### Core 인프라 (VPC, Security Groups, Base IAM, Bastion) - SOPS 설정 후

```bash
# Core 인프라 템플릿 생성
npm run cdk:core:synth

# Core 인프라 배포 (VPC, Security Groups, Base IAM, Bastion)
npm run cdk:core:deploy

# Core 변경사항 확인
npm run cdk:core:diff

# Core 스택 목록
npm run cdk:core:list

# Core 인프라 제거
npm run cdk:core:destroy
```

### 프로젝트 별 인프라 - SOPS 설정 후

```bash
# 프로젝트 별 인프라 배포
npm run cdk:project:deploy

# 프로젝트 별 변경사항 확인
npm run cdk:project:diff

# 프로젝트 별 스택 목록
npm run cdk:project:list

# 프로젝트 별 인프라 제거
npm run cdk:project:destroy
```

## 도메인 및 SSL 인증서 설정

이 프로젝트는 **모든 SSL 인증서를 수동으로 관리**합니다:

- **CERTIFICATE_ARN 필수**: 모든 인증서는 사전에 수동으로 생성 후 ARN 제공
- **안정성 향상**: DNS 전파 및 캐시 문제로 인한 배포 실패 방지
- **예측 가능성**: 모든 배포가 동일한 패턴으로 수행

### 인증서 준비 및 배포 프로세스

#### 단계 1: SSL 인증서 수동 생성 (선택사항)

**옵션 A: CloudFlare Origin Server 인증서

CloudFlare를 사용하는 경우:

1. **Cloudflare에서 도메인 관리**: 네임서버를 Cloudflare로 설정
2. **Cloudflare Origin Server 인증서 생성**:
1. **Cloudflare 대시보드** > **SSL/TLS** > **Origin Server** 접속
2. **Create Certificate** 클릭
3. **인증서 설정**:
   - Hostnames: `*.domain.com, domain.com`
   - Certificate Validity: 15 years
   - Key type: RSA (2048)
4. **Create** 클릭 후 Certificate와 Private Key 복사 및 안전한 곳에 저장

#### 3. AWS ACM에 인증서 가져오기
1. **AWS Certificate Manager (ACM) 접속**
2. **인증서 가져오기** 클릭
3. **인증서 정보 입력**:
   - Certificate body: Cloudflare에서 생성한 Certificate 붙여넣기
   - Certificate private key: Cloudflare에서 생성한 Private Key 붙여넣기
   - Certificate chain: (비워두기)
4. **Import** 클릭 후 생성된 인증서 ARN 복사

**옵션 B: AWS ACM 수동 생성**

Route53 또는 외부 DNS를 사용하는 경우:

1. **AWS Certificate Manager 접속**
2. **인증서 요청** 클릭
3. **도메인 입력**:
   - 도메인: `*.domain.com, domain.com`
   - 검증 방법: DNS 검증
4. **DNS 레코드 추가**: ACM에서 제공하는 CNAME 레코드를 DNS 제공업체에 추가
5. **검증 완료 후 ARN 복사**

#### 단계 2: 환경변수 설정
```bash
# .env 파일에 추가
CERTIFICATE_ARN=arn:aws:acm:ap-northeast-2:123456789012:certificate/xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx
DOMAIN_NAME=domain.com
SUBDOMAIN_API=api
SUBDOMAIN_WORKER=worker
SUBDOMAIN_ADMIN=admin
```

#### 단계 3: ALB 배포
```bash
npm run cdk:project:deploy ProjectAlbStack
```

#### 단계 4: DNS 레코드 수동 설정

ALB 배포 출력에서 제공되는 ALB 엔드포인트를 사용하여 DNS 레코드 설정:
ALB 배포 완료 후 CloudFormation 출력값에서 ALB 엔드포인트 확인하여 Cloudflare DNS에 CNAME 레코드 추가:

1. **Cloudflare 대시보드** > **DNS** > **Records** 접속
2. **CNAME 레코드 추가**:
   - Record 1: `api` → `your-alb-123456789.ap-northeast-2.elb.amazonaws.com`
   - Record 2: `worker` → `your-alb-123456789.ap-northeast-2.elb.amazonaws.com`
   - Record 3: `admin` → `your-alb-123456789.ap-northeast-2.elb.amazonaws.com`
   - Proxy status: **DNS only**
   - TTL: Auto

#### 단계 5: 추가 설정

**CloudFlare 사용 시 SSL/TLS 암호화 모드 설정**
- **SSL/TLS** > **Overview** > **Encryption mode**: **Full (strict)** 선택
- End-to-end encryption 활성화 (Cloudflare ↔ ALB 간 SSL 통신)

## 컨테이너 설정

### API 서비스

- **포트**: 3000
- **연결**: `${SUBDOMAIN_API}.${DOMAIN_NAME}`
- **헬스 체크**: `/health`

### Worker 서비스

- **포트**: 3011
- **연결**: `${SUBDOMAIN_WORKER}.${DOMAIN_NAME}`
- **헬스 체크**: `/health`

### Admin 서비스

- **포트**: 3001
- **연결**: `${SUBDOMAIN_ADMIN}.${DOMAIN_NAME}`
- **헬스 체크**: `/health`

## ECS 서비스 스케일링 관리

### Auto Scaling 아키텍처

ECS 서비스는 Auto Scaling을 통해 트래픽 변화에 대응합니다:

- **자동 스케일링**: CPU/메모리 메트릭 기반으로 예상치 못한 부하 증가에 대응
- **수동 스케일링**: 이벤트나 프로모션 등 예상되는 트래픽 증가에 사전 대비
- **하이브리드 접근**: maxCapacity 내에서 자동/수동 스케일링 모두 활용
- **Triple Service Architecture**: API, Worker, Admin 서비스 독립적 스케일링

### 수동 스케일링 명령어

#### 1. 서비스 Desired Count 변경

```bash
# API 서비스를 5개 태스크로 스케일
aws ecs update-service \
  --cluster project-cluster \
  --service project-api-service \
  --desired-count 5

# Worker 서비스를 3개 태스크로 스케일
aws ecs update-service \
  --cluster project-cluster \
  --service project-worker-service \
  --desired-count 3

# Admin 서비스를 2개 태스크로 스케일
aws ecs update-service \
  --cluster project-cluster \
  --service project-admin-service \
  --desired-count 2
```

#### 2. Auto Scaling 제한값 업데이트

```bash
# API 서비스 스케일링 제한값 변경
aws application-autoscaling update-scalable-target \
  --service-namespace ecs \
  --resource-id service/project-cluster/project-api-service \
  --scalable-dimension ecs:service:DesiredCount \
  --min-capacity 2 \
  --max-capacity 10

# Worker 서비스 스케일링 제한값 변경
aws application-autoscaling update-scalable-target \
  --service-namespace ecs \
  --resource-id service/project-cluster/project-worker-service \
  --scalable-dimension ecs:service:DesiredCount \
  --min-capacity 1 \
  --max-capacity 5

# Admin 서비스 스케일링 제한값 변경
aws application-autoscaling update-scalable-target \
  --service-namespace ecs \
  --resource-id service/project-cluster/project-admin-service \
  --scalable-dimension ecs:service:DesiredCount \
  --min-capacity 1 \
  --max-capacity 3
```

#### 3. 현재 서비스 상태 확인

```bash
# 현재 서비스 상세 정보 조회
aws ecs describe-services \
  --cluster project-cluster \
  --services project-api-service project-worker-service project-admin-service \
  --query 'services[*].{ServiceName:serviceName,RunningCount:runningCount,DesiredCount:desiredCount,PendingCount:pendingCount}'

# Auto Scaling 타겟 상세 정보 조회
aws application-autoscaling describe-scalable-targets \
  --service-namespace ecs \
  --resource-ids service/project-cluster/project-api-service service/project-cluster-dev/project-worker-service service/project-cluster-dev/project-admin-service \
  --scalable-dimension ecs:service:DesiredCount
```

#### 4. 스케일링 활동 모니터링

```bash
# 최근 스케일링 활동 조회
aws application-autoscaling describe-scaling-activities \
  --service-namespace ecs \
  --resource-id service/project-cluster/project-api-service \
  --scalable-dimension ecs:service:DesiredCount \
  --max-results 10
```

### 스케일링 모범 사례

1. **사전 이벤트 스케일링**: 예상 트래픽 증가 15-30분 전에 스케일 업
2. **점진적 스케일링**: 리소스 경합을 피하기 위해 단계적으로 용량 증가
3. **리소스 모니터링**: 스케일링 이벤트 중 CPU, 메모리, 커스텀 메트릭 관찰
4. **신중한 스케일 다운**: 이벤트 후 안정성 유지를 위해 점진적으로 용량 감소
5. **스케일링 테스트**: 프로덕션 배포 전 스테이징 환경에서 스케일링 동작 검증

### 긴급 스케일링

즉시 스케일링이 필요한 경우:

```bash
# 긴급 스케일 아웃 (최대 용량)
aws ecs update-service \
  --cluster project-cluster \
  --service project-api-service \
  --desired-count 10

# 긴급 스케일 인 (최소 용량)
aws ecs update-service \
  --cluster project-cluster \
  --service project-api-service \
  --desired-count 1
```

### ECS 서비스 강제 재시작

태스크 오류로 인한 교착상태나 자동 회복이 어려운 상황에서 서비스를 강제로 재시작:

```bash
# API 서비스 강제 재시작 (새 배포 강제)
aws ecs update-service \
  --cluster project-cluster \
  --service project-api-service \
  --force-new-deployment

# Worker 서비스 강제 재시작 (새 배포 강제)
aws ecs update-service \
  --cluster project-cluster \
  --service project-worker-service \
  --force-new-deployment

# Admin 서비스 강제 재시작 (새 배포 강제)
aws ecs update-service \
  --cluster project-cluster \
  --service project-admin-service \
  --force-new-deployment

# 모든 태스크 즉시 중지 (새 태스크로 교체)
aws ecs update-service \
  --cluster project-cluster \
  --service project-api-service \
  --force-new-deployment \
  --desired-count 0

# 서비스 즉시 복구 (desired count 원복)
aws ecs update-service \
  --cluster project-cluster \
  --service project-api-service \
  --desired-count 2
```

### 특정 태스크 강제 중지

문제가 있는 개별 태스크를 강제 중지:

```bash
# 현재 실행 중인 태스크 목록 조회
aws ecs list-tasks \
  --cluster project-cluster \
  --service-name project-api-service

# 특정 태스크 강제 중지 (자동으로 새 태스크 시작됨)
aws ecs stop-task \
  --cluster project-cluster \
  --task arn:aws:ecs:ap-northeast-2:123456789012:task/project-cluster/1234567890abcdef \
  --reason "Manual restart due to task deadlock"
```

### 서비스 상태 진단

```bash
# 서비스 이벤트 로그 확인 (최근 문제 파악)
aws ecs describe-services \
  --cluster project-cluster \
  --services project-api-service \
  --query 'services[0].events[0:10]'

# 태스크 상태 및 실패 원인 확인
aws ecs describe-tasks \
  --cluster project-cluster \
  --tasks $(aws ecs list-tasks --cluster project-cluster --service-name project-api-service --query 'taskArns[0]' --output text) \
  --query 'tasks[0].{TaskArn:taskArn,LastStatus:lastStatus,HealthStatus:healthStatus,StoppedReason:stoppedReason}'
```

## 트러블슈팅

프로젝트 진행 중 발생한 주요 이슈와 해결 방법입니다.

| 이슈 | 설명 | 상세 문서 |
|------|------|-----------|
| VPC 구성 | CDK 고수준 Construct의 자동 생성 이슈 | [📖 상세보기](docs/vpc-configuration.md) |
| 스택 간 통신 | CloudFormation Export/Import 패턴 | [📖 상세보기](docs/stack-communication.md) |
| CDK 캐시 | cdk.out 캐시로 인한 배포 불일치 | [📖 상세보기](docs/cdk-cache-issues.md) |
| Blue/Green 배포 | CodeDeploy 타겟 그룹 설정 | [📖 상세보기](docs/blue-green-deployment.md) |
| Cloudflare-ALB | 무한 리디렉션 루프 해결 | [📖 상세보기](docs/cloudflare-alb-redirect.md) |
| Route53 DNS | DNS 검증 타임아웃 이슈 | [📖 상세보기](docs/route53-dns-timeout.md) |
| CloudFormation 토큰 | Token List 처리 방법 | [📖 상세보기](docs/cloudformation-tokens.md) |
| ECS-RDS 연결 | 보안 및 인증 정보 관리 | [📖 상세보기](docs/ecs-rds-connection.md) |
| Private Subnet | Import 시 배열 처리 | [📖 상세보기](docs/subnet-import.md) |
| 기타 이슈 | EC2 OS 버전, 협업, 배포 자동화 | [📖 상세보기](docs/additional-issues.md) |