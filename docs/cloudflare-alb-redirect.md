# Cloudflare-ALB 무한 리디렉션: SSL/TLS 모드 설정 이슈

## 문제 상황

Cloudflare를 통해 ALB에 접근할 때 무한 리디렉션 루프가 발생하여 사이트에 접근할 수 없는 문제가 발생했습니다.

### 증상
- 브라우저에서 "ERR_TOO_MANY_REDIRECTS" 오류
- 사이트 접속 시 무한 로딩
- HTTP와 HTTPS 간 계속 리디렉션
- curl 테스트 시 301/302 응답 반복

### 에러 예시
```
This page isn't working
example.com redirected you too many times.
Try clearing your cookies.
ERR_TOO_MANY_REDIRECTS
```

## 근본 원인

### 통신 흐름 분석
```
User → Cloudflare (HTTPS) → ALB (HTTP) → Redirect to HTTPS → Cloudflare → ...
```

### 문제 발생 메커니즘
1. **Cloudflare Flexible 모드**: Cloudflare는 백엔드(ALB)에 HTTP로 요청
2. **ALB HTTPS 강제**: ALB는 HTTP 요청을 HTTPS로 리디렉션
3. **무한 루프**: Cloudflare가 다시 HTTP로 요청하여 루프 발생

### Cloudflare SSL/TLS 모드
- **Off**: SSL 비활성화 (비권장)
- **Flexible**: 사용자↔CF는 HTTPS, CF↔Origin은 HTTP
- **Full**: 모든 구간 HTTPS, 인증서 검증 안 함
- **Full (Strict)**: 모든 구간 HTTPS, 유효한 인증서 필요

## 해결 방법

### 1. Cloudflare SSL/TLS 모드 변경

```
1. Cloudflare 대시보드 접속
2. SSL/TLS → Overview
3. Encryption mode를 "Full (Strict)"로 변경
4. 저장 및 캐시 퍼지
```

### 2. ALB 리스너 구성 확인

```typescript
// HTTP Listener - HTTPS로 리디렉션
const httpListener = alb.addListener("HttpListener", {
  port: 80,
  protocol: elbv2.ApplicationProtocol.HTTP,
  defaultAction: elbv2.ListenerAction.redirect({
    port: "443",
    protocol: elbv2.ApplicationProtocol.HTTPS,
    permanent: true,
  }),
});

// HTTPS Listener - 실제 처리
const httpsListener = alb.addListener("HttpsListener", {
  port: 443,
  protocol: elbv2.ApplicationProtocol.HTTPS,
  certificates: [certificate],
  defaultTargetGroups: [targetGroup],
});
```

### 3. Origin 인증서 구성

#### Option A: CloudFlare Origin Certificate
```bash
# CloudFlare에서 Origin Certificate 생성
1. SSL/TLS → Origin Server → Create Certificate
2. Hostnames: *.example.com, example.com
3. Validity: 15 years
4. Create 클릭

# AWS ACM에 Import
1. AWS Certificate Manager 접속
2. Import Certificate
3. Certificate body: CloudFlare에서 생성한 인증서
4. Private key: CloudFlare에서 생성한 키
5. Import
```

#### Option B: ACM 인증서 사용
```typescript
const certificate = new acm.Certificate(this, "Certificate", {
  domainName: "*.example.com",
  subjectAlternativeNames: ["example.com"],
  validation: acm.CertificateValidation.fromDns(),
});
```

## 예방 방법

### 1. 초기 설정 체크리스트
- [ ] CloudFlare SSL 모드: Full (Strict) 설정
- [ ] ALB에 유효한 SSL 인증서 설치
- [ ] 헬스체크 경로 HTTPS 지원 확인
- [ ] Security Group에서 443 포트 허용

### 2. CloudFlare 페이지 규칙
```
# 특정 경로 SSL 모드 오버라이드 (필요시)
Page Rule: api.example.com/*
SSL: Full (Strict)
Cache Level: Bypass
```

### 3. 테스트 방법
```bash
# Direct ALB 테스트 (CloudFlare 우회)
curl -H "Host: example.com" https://alb-12345.region.elb.amazonaws.com

# CloudFlare 경유 테스트
curl -I https://example.com

# SSL 인증서 확인
openssl s_client -connect example.com:443 -servername example.com
```

## 디버깅

### 1. CloudFlare 로그 확인
```
1. Analytics → Traffic
2. Security → Events
3. SSL/TLS → Edge Certificates
```

### 2. ALB 액세스 로그 분석
```bash
# S3에서 ALB 로그 다운로드
aws s3 cp s3://my-alb-logs/AWSLogs/.../2024/01/01/ . --recursive

# 리디렉션 패턴 확인
grep "301\|302" *.log | head -20
```

### 3. 헤더 추적
```bash
# CloudFlare가 추가하는 헤더 확인
curl -I https://example.com | grep -i "cf-"

# X-Forwarded-Proto 헤더 확인
curl -H "X-Forwarded-Proto: http" https://example.com
```

## 추가 고려사항

### 1. CloudFlare 프록시 설정
```
DNS Records:
- Type: CNAME
- Name: @
- Target: alb-12345.region.elb.amazonaws.com
- Proxy status: Proxied (Orange Cloud)
- TTL: Auto
```

### 2. ALB Security Group
```typescript
const albSecurityGroup = new ec2.SecurityGroup(this, "AlbSG", {
  vpc: vpc,
  allowAllOutbound: true,
});

// CloudFlare IP 범위 허용
const cloudflareIPs = [
  "173.245.48.0/20",
  "103.21.244.0/22",
  "103.22.200.0/22",
  // ... CloudFlare 공식 IP 리스트
];

cloudflareIPs.forEach(ip => {
  albSecurityGroup.addIngressRule(
    ec2.Peer.ipv4(ip),
    ec2.Port.tcp(443),
    "Allow HTTPS from CloudFlare"
  );
});
```

### 3. 성능 최적화
- **CloudFlare 캐싱**: 정적 자산 캐싱 활성화
- **압축**: Brotli 압축 활성화
- **HTTP/2**: 자동 활성화됨
- **Early Hints**: Link 헤더 기반 리소스 힌트

## 참고 자료

- [CloudFlare SSL/TLS Encryption Modes](https://developers.cloudflare.com/ssl/origin-configuration/ssl-modes/)
- [CloudFlare Origin CA Certificates](https://developers.cloudflare.com/ssl/origin-configuration/origin-ca/)
- [AWS ALB HTTPS Listeners](https://docs.aws.amazon.com/elasticloadbalancing/latest/application/create-https-listener.html)
- [CloudFlare IP Ranges](https://www.cloudflare.com/ips/)