# Route53 DNS 검증 타임아웃: ACM 인증서 생성 지연 이슈

## 문제 상황

Route53 Hosted Zone과 ACM Certificate를 CDK로 동시에 생성할 때, DNS 검증이 실패하여 CloudFormation 스택이 최대 2일간 대기 후 타임아웃되는 문제가 발생했습니다.

### 증상
- CloudFormation 스택이 CREATE_IN_PROGRESS 상태로 장시간 정체
- ACM Certificate가 "Pending Validation" 상태 유지
- 1-2일 후 스택 생성 실패 및 롤백
- DNS 레코드가 전파되지 않음

### 에러 예시
```
Resource handler returned message: "Certificate validation timed out waiting for
DNS records" (HandlerErrorCode: GeneralServiceException)

Stack:arn:aws:cloudformation:region:account:stack/MyStack
Status: CREATE_FAILED
```

## 근본 원인

### DNS 검증 프로세스
1. **Hosted Zone 생성**: 새로운 네임서버 할당
2. **ACM Certificate 요청**: DNS 검증용 CNAME 레코드 생성
3. **DNS 검증 시도**: ACM이 CNAME 레코드 확인
4. **문제점**: 도메인이 아직 새 네임서버를 사용하지 않음

### 타이밍 이슈
```
CDK Deploy → Route53 생성 → ACM 생성 → DNS 검증 시도 → 실패
                 ↑                           ↓
         네임서버 미변경              검증 불가능
```

### DNS 캐싱 문제
- **TTL (Time To Live)**: 기존 DNS 레코드의 캐시 시간
- **글로벌 DNS 전파**: 전 세계 DNS 서버 동기화에 24-48시간 소요
- **도메인 등록업체**: 네임서버 변경 반영 지연

## 해결 방법

### 방법 1: 2단계 배포 (권장)

#### Step 1: Route53 Hosted Zone만 배포
```typescript
// route53-stack.ts
export class Route53Stack extends Stack {
  public readonly hostedZone: route53.HostedZone;

  constructor(scope: Construct, id: string, props: StackProps) {
    super(scope, id, props);

    this.hostedZone = new route53.HostedZone(this, "HostedZone", {
      zoneName: "example.com",
    });

    // 네임서버 출력
    new CfnOutput(this, "NameServers", {
      value: Fn.join(",", this.hostedZone.hostedZoneNameServers || []),
      description: "Update your domain registrar with these nameservers",
    });
  }
}
```

```bash
# Route53만 먼저 배포
cdk deploy Route53Stack

# 출력된 네임서버를 도메인 등록업체에 설정
# 24-48시간 대기 (DNS 전파)
```

#### Step 2: ACM과 ALB 배포
```typescript
// alb-stack.ts
export class AlbStack extends Stack {
  constructor(scope: Construct, id: string, props: AlbStackProps) {
    super(scope, id, props);

    // 기존 Hosted Zone 조회
    const hostedZone = route53.HostedZone.fromLookup(this, "Zone", {
      domainName: "example.com",
    });

    // ACM Certificate 생성 (DNS 검증)
    const certificate = new acm.Certificate(this, "Certificate", {
      domainName: "*.example.com",
      validation: acm.CertificateValidation.fromDns(hostedZone),
    });
  }
}
```

### 방법 2: 수동 인증서 관리 (대안)

```typescript
// 사전에 생성한 인증서 ARN 사용
const certificate = acm.Certificate.fromCertificateArn(
  this,
  "Certificate",
  process.env.CERTIFICATE_ARN!
);
```

### 방법 3: Email 검증 (비권장)

```typescript
const certificate = new acm.Certificate(this, "Certificate", {
  domainName: "*.example.com",
  validation: acm.CertificateValidation.fromEmail({
    "example.com": "admin@example.com",
  }),
});
```

## 예방 방법

### 1. 프로젝트 초기 설정
```bash
# 1. 도메인 구매/준비
# 2. Route53 Hosted Zone 생성
# 3. 네임서버 변경 및 전파 대기
# 4. DNS 전파 확인
nslookup -type=NS example.com
dig NS example.com

# 5. 이후 인프라 배포
```

### 2. DNS 전파 확인 스크립트
```bash
#!/bin/bash
DOMAIN="example.com"
EXPECTED_NS="ns-123.awsdns-45.com"

check_dns() {
  CURRENT_NS=$(dig +short NS $DOMAIN | head -n1)
  if [[ "$CURRENT_NS" == *"$EXPECTED_NS"* ]]; then
    echo "DNS propagated successfully"
    return 0
  else
    echo "DNS not yet propagated. Current: $CURRENT_NS"
    return 1
  fi
}

# 반복 확인
while ! check_dns; do
  echo "Waiting for DNS propagation..."
  sleep 300  # 5분마다 확인
done
```

### 3. 인증서 사전 생성
```bash
# AWS CLI로 인증서 생성
aws acm request-certificate \
  --domain-name "*.example.com" \
  --subject-alternative-names "example.com" \
  --validation-method DNS \
  --region us-east-1  # CloudFront용은 us-east-1 필수

# DNS 검증 레코드 추가
aws acm describe-certificate \
  --certificate-arn arn:aws:acm:... \
  --query 'Certificate.DomainValidationOptions[0].ResourceRecord'
```

## 모범 사례

### 1. 인프라 배포 순서
```
1. Auth (KMS) → 2. Route53 → [DNS 전파 대기] →
3. Core (VPC, SG) → 4. ACM → 5. Project (ALB, ECS)
```

### 2. 환경변수 활용
```typescript
// 유연한 인증서 관리
const certificateArn = process.env.CERTIFICATE_ARN;
const certificate = certificateArn
  ? acm.Certificate.fromCertificateArn(this, "Cert", certificateArn)
  : new acm.Certificate(this, "Cert", {
      domainName: "*.example.com",
      validation: acm.CertificateValidation.fromDns(),
    });
```

### 3. 다중 지역 고려
```typescript
// CloudFront용 인증서는 us-east-1에 생성
const usCert = new acm.DnsValidatedCertificate(this, "CloudFrontCert", {
  domainName: "*.example.com",
  hostedZone: hostedZone,
  region: "us-east-1",  // CloudFront 요구사항
});
```

## 트러블슈팅

### DNS 검증 실패 시
```bash
# CNAME 레코드 확인
aws route53 list-resource-record-sets \
  --hosted-zone-id Z1234567890ABC \
  --query "ResourceRecordSets[?Type=='CNAME']"

# 수동으로 검증 레코드 추가
aws route53 change-resource-record-sets \
  --hosted-zone-id Z1234567890ABC \
  --change-batch file://validation-record.json
```

### 스택 정리
```bash
# 실패한 스택 강제 삭제
aws cloudformation delete-stack \
  --stack-name MyStack \
  --retain-resources ACMCertificate  # 인증서는 보존
```

## 참고 자료

- [ACM DNS Validation](https://docs.aws.amazon.com/acm/latest/userguide/dns-validation.html)
- [Route53 DNS Propagation](https://docs.aws.amazon.com/Route53/latest/DeveloperGuide/troubleshooting-dns.html)
- [CDK DNS Validated Certificate](https://docs.aws.amazon.com/cdk/api/v2/docs/aws-cdk-lib.aws_certificatemanager.DnsValidatedCertificate.html)