# VPC 구성: CDK 고수준 Construct의 자동 생성 이슈

## 문제 상황

CDK의 고수준 `ec2.Vpc` Construct를 기본 설정으로 사용할 경우, 예상치 못한 네트워크 구성이 자동으로 생성되는 문제가 발생했습니다.

### 증상
- 불필요하게 많은 라우팅 테이블 생성
- 보안 모범 사례에 맞지 않는 라우팅 경로 설정
- 서브넷 구성에 대한 제어권 부족
- 리소스 낭비와 관리 복잡성 증가

## 근본 원인

CDK의 고수준 Construct는 개발자 편의를 위해 많은 설정을 자동화하지만, 이로 인해:

1. **자동 서브넷 생성**: 기본적으로 가용 영역당 Public, Private, Isolated 서브넷을 자동 생성
2. **라우팅 테이블 자동 생성**: 각 서브넷마다 개별 라우팅 테이블 생성
3. **기본 라우팅 규칙**: 모든 Private 서브넷에 NAT Gateway 경로 자동 추가
4. **제어권 부족**: 세부적인 네트워크 토폴로지 커스터마이징 어려움

## 해결 방법

### 1단계: 서브넷 자동 생성 비활성화

```typescript
const vpc = new ec2.Vpc(this, "MyVpc", {
  ipAddresses: ec2.IpAddresses.cidr("10.0.0.0/16"),
  maxAzs: 2,
  subnetConfiguration: [], // 빈 배열로 자동 생성 완전 방지
  createInternetGateway: false, // 수동으로 생성
  enableDnsHostnames: true,
  enableDnsSupport: true,
});
```

### 2단계: 수동으로 네트워크 구성 요소 정의

```typescript
// Internet Gateway
const igw = new ec2.CfnInternetGateway(this, "IGW", {
  tags: [{ key: "Name", value: "my-igw" }],
});

// VPC Gateway Attachment
new ec2.CfnVPCGatewayAttachment(this, "IGWAttachment", {
  vpcId: vpc.vpcId,
  internetGatewayId: igw.ref,
});

// 서브넷 수동 생성
const publicSubnet = new ec2.CfnSubnet(this, "PublicSubnet", {
  vpcId: vpc.vpcId,
  cidrBlock: "10.0.0.0/20",
  availabilityZone: "ap-northeast-2a",
  mapPublicIpOnLaunch: true,
  tags: [{ key: "Name", value: "my-public" }],
});

// 라우팅 테이블 수동 생성
const publicRouteTable = new ec2.CfnRouteTable(this, "PublicRouteTable", {
  vpcId: vpc.vpcId,
  tags: [{ key: "Name", value: "my-public-rt" }],
});

// 라우팅 규칙 정의
new ec2.CfnRoute(this, "PublicRoute", {
  routeTableId: publicRouteTable.ref,
  destinationCidrBlock: "0.0.0.0/0",
  gatewayId: igw.ref,
});
```

### 3단계: ISubnet 인터페이스를 위한 래퍼 생성

```typescript
// CDK의 다른 구성 요소와 호환성을 위해 ISubnet 인터페이스로 래핑
const publicSubnets = [
  ec2.Subnet.fromSubnetAttributes(this, "PublicSubnetRef", {
    subnetId: publicSubnet.ref,
    availabilityZone: "ap-northeast-2a",
  }),
];
```

## 예방 방법

1. **인프라 요구사항 명확화**: 프로젝트 시작 전 네트워크 토폴로지 설계
2. **L1 Construct 활용**: 세밀한 제어가 필요한 경우 Cfn 프리픽스가 붙은 L1 Construct 사용
3. **코드 리뷰**: VPC 관련 변경사항은 반드시 네트워크 전문가 리뷰
4. **테스트 환경**: 프로덕션 배포 전 개발 환경에서 네트워크 구성 검증

## 장점

- **완전한 제어권**: 모든 네트워크 구성 요소를 명시적으로 관리
- **리소스 최적화**: 필요한 구성 요소만 생성하여 비용 절감
- **보안 강화**: 명시적인 라우팅 규칙으로 의도하지 않은 노출 방지
- **일관성**: 모든 환경에서 동일한 네트워크 토폴로지 보장

## 참고 자료

- [AWS CDK ec2.Vpc Construct](https://docs.aws.amazon.com/cdk/api/v2/docs/aws-cdk-lib.aws_ec2.Vpc.html)
- [AWS CDK L1 vs L2 Constructs](https://docs.aws.amazon.com/cdk/v2/guide/constructs.html)
- [VPC 설계 모범 사례](https://docs.aws.amazon.com/vpc/latest/userguide/vpc-security-best-practices.html)