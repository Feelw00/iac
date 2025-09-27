# 스택 간 정보 전달: CloudFormation Export/Import 패턴

## 문제 상황

분리된 CDK 스택 간 리소스 정보를 공유하려 할 때 여러 문제가 발생했습니다.

### 증상
- `fromLookup` 메서드 사용 시 리소스를 찾지 못함
- 동일한 이름의 리소스가 여러 개 존재할 때 잘못된 리소스 선택
- 가용 영역(AZ) 등 컨텍스트 정보 누락
- 스택 간 순환 참조 오류

### 에러 예시
```
Error: No VPC found matching {"vpcName":"my-vpc"}
Error: Circular dependency between resources
```

## 근본 원인

### 1. fromLookup의 한계
- 컴파일 시점에 AWS 계정을 조회하여 컨텍스트 캐싱
- 리소스 이름 중복 시 첫 번째 매칭 반환
- 필수 메타데이터 누락 가능성

### 2. 직접 참조의 문제
- 스택이 분리된 CDK 앱에서는 직접 객체 참조 불가
- TypeScript 타입은 공유되지만 런타임 객체는 격리

### 3. 순환 참조
- 스택 A가 스택 B의 리소스를 참조하고, 스택 B가 스택 A의 리소스를 참조

## 해결 방법

### 방법 1: 단일 CDK App 내에서 Props 전달 (권장)

```typescript
// bin/app.ts
const vpcStack = new VpcStack(app, "VpcStack", { env });
const albStack = new AlbStack(app, "AlbStack", {
  env,
  vpc: vpcStack.vpc,  // 직접 참조 전달
  publicSubnets: vpcStack.publicSubnets,
});
albStack.addDependency(vpcStack); // 명시적 의존성
```

### 방법 2: CloudFormation Export/Import (분리된 App)

#### Core Stack에서 Export
```typescript
// Core VPC Stack
new CfnOutput(this, "VpcId", {
  value: this.vpc.vpcId,
  description: "VPC ID",
  exportName: "MyVpcId",
});

new CfnOutput(this, "PublicSubnetIds", {
  value: this.publicSubnets.map(s => s.subnetId).join(","),
  description: "Public Subnet IDs",
  exportName: "MyPublicSubnetIds",
});
```

#### Project Stack에서 Import
```typescript
// CoreImports Helper Class
export class CoreImports {
  readonly vpcId: string;
  readonly publicSubnetIds: string;

  constructor() {
    this.vpcId = Fn.importValue("MyVpcId");
    this.publicSubnetIds = Fn.importValue("MyPublicSubnetIds");
  }

  getVpc(scope: Construct): ec2.IVpc {
    return ec2.Vpc.fromVpcAttributes(scope, "ImportedVpc", {
      vpcId: this.vpcId,
      availabilityZones: ["ap-northeast-2a", "ap-northeast-2c"],
    });
  }

  getPublicSubnets(scope: Construct): ec2.ISubnet[] {
    const subnetIds = Fn.split(",", this.publicSubnetIds);
    return [
      ec2.Subnet.fromSubnetId(scope, "Subnet1", Fn.select(0, subnetIds)),
      ec2.Subnet.fromSubnetId(scope, "Subnet2", Fn.select(1, subnetIds)),
    ];
  }
}

// 사용 예시
const coreImports = new CoreImports();
const vpc = coreImports.getVpc(this);
```

## 예방 방법

### 1. 스택 설계 원칙
- **단방향 의존성**: 계층적 구조로 순환 참조 방지
- **명확한 경계**: Core/Project 인프라 분리
- **Export 네이밍 규칙**: 고유하고 의미있는 이름 사용

### 2. 의존성 관리
```typescript
// 명시적 의존성 선언
projectStack.addDependency(coreStack);

// 배포 순서 확인
// 1. Core 인프라 먼저 배포
// 2. Export 확인
// 3. Project 인프라 배포
```

### 3. 테스트 전략
- 개발 환경에서 Export/Import 검증
- `cdk diff`로 변경사항 사전 확인
- 단계별 배포로 의존성 검증

## 장점

### CloudFormation Export/Import 패턴
- **느슨한 결합**: 스택 간 독립적 관리
- **재사용성**: 여러 프로젝트에서 Core 인프라 공유
- **버전 관리**: 각 스택 독립적 버전 관리

### Props 전달 패턴
- **타입 안정성**: TypeScript 타입 검증
- **간단한 구조**: 단일 CDK App 내 관리
- **즉각적인 피드백**: 컴파일 타임 오류 감지

## 주의사항

1. **Export 제한**: CloudFormation Export는 리전당 최대 1000개
2. **Import 불변성**: Export된 값은 사용 중일 때 변경 불가
3. **배포 순서**: Core → Project 순서 준수 필수

## 참고 자료

- [CDK Cross-Stack References](https://docs.aws.amazon.com/cdk/v2/guide/resources.html#cross-stack)
- [CloudFormation Outputs](https://docs.aws.amazon.com/AWSCloudFormation/latest/UserGuide/outputs-section-structure.html)
- [CDK Best Practices](https://docs.aws.amazon.com/cdk/v2/guide/best-practices.html)