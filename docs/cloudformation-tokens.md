# CloudFormation Token 처리: JavaScript 메서드 사용 제한

## 문제 상황

CDK에서 CloudFormation 토큰 배열에 JavaScript의 일반적인 배열 메서드를 사용할 때 오류가 발생했습니다.

### 증상
- `.join()` 메서드 사용 시 빌드 실패
- 배열 토큰을 문자열로 변환할 때 오류
- CloudFormation 템플릿 생성 실패

### 에러 예시
```
Error: Found an encoded list token string in a scalar string context.
Use `Fn.join()` or other CloudFormation functions instead.

TypeError: Cannot read property 'join' of undefined
Resolution error: Cannot use tokens in a JSON context
```

## 근본 원인

### CloudFormation Token의 특성
1. **컴파일 타임 vs 런타임**: CDK는 컴파일 타임에 실행, CloudFormation은 런타임에 실행
2. **토큰 플레이스홀더**: 실제 값은 CloudFormation 배포 시점에 결정
3. **타입 시스템**: TypeScript에서는 배열로 보이지만 실제로는 토큰 문자열

### 문제가 되는 코드 패턴
```typescript
// ❌ 잘못된 방법
const nameServers = hostedZone.hostedZoneNameServers;
const nameServerString = nameServers.join(",");  // 오류 발생

// ❌ 배열 메서드 사용
const subnets = vpc.publicSubnets;
const subnetIds = subnets.map(s => s.subnetId).join(",");  // 오류 발생
```

## 해결 방법

### 1. Fn.join() 사용 (권장)

```typescript
// ✅ 올바른 방법
import { Fn } from "aws-cdk-lib";

// 배열 토큰을 문자열로 변환
const nameServerString = Fn.join(",", hostedZone.hostedZoneNameServers || []);

// 서브넷 ID 배열 처리
const subnetIds = Fn.join(",", vpc.publicSubnets.map(s => s.subnetId));
```

### 2. Fn.split()로 다시 배열화

```typescript
// CloudFormation Export에서 가져온 comma-separated string을 배열로 변환
const subnetIdsString = Fn.importValue("MySubnetIds");
const subnetIdsArray = Fn.split(",", subnetIdsString);

// 개별 원소 접근
const firstSubnet = Fn.select(0, subnetIdsArray);
const secondSubnet = Fn.select(1, subnetIdsArray);
```

### 3. CloudFormation 함수 조합

```typescript
// 복잡한 처리 예시
const availabilityZones = Fn.getAzs();  // 리전의 모든 AZ
const azCount = Fn.length(availabilityZones);
const firstTwoAzs = [
  Fn.select(0, availabilityZones),
  Fn.select(1, availabilityZones),
];

// 조건부 처리
const isProd = Fn.equals(Fn.ref("Environment"), "production");
const instanceType = Fn.conditionIf(
  isProd,
  "t3.large",
  "t3.micro"
);
```

## 실제 사용 예시

### 예시 1: VPC 서브넷 Export

```typescript
// Export 시
new CfnOutput(this, "PrivateSubnetIds", {
  value: Fn.join(",", this.privateSubnets.map(s => s.subnetId)),
  exportName: "MyPrivateSubnetIds",
});

// Import 시
export class CoreImports {
  readonly privateSubnetIds: string;

  constructor() {
    this.privateSubnetIds = Fn.importValue("MyPrivateSubnetIds");
  }

  getPrivateSubnets(scope: Construct): ec2.ISubnet[] {
    const subnetIds = Fn.split(",", this.privateSubnetIds);
    return [
      ec2.Subnet.fromSubnetId(scope, "PrivateSubnet1", Fn.select(0, subnetIds)),
      ec2.Subnet.fromSubnetId(scope, "PrivateSubnet2", Fn.select(1, subnetIds)),
    ];
  }
}
```

### 예시 2: Route53 네임서버 처리

```typescript
// ❌ 잘못된 방법
const nameServers = hostedZone.hostedZoneNameServers.join(",");

// ✅ 올바른 방법
const nameServers = Fn.join(",", hostedZone.hostedZoneNameServers || []);

new CfnOutput(this, "NameServers", {
  value: nameServers,
  description: "Update nameservers at your domain registrar",
});
```

### 예시 3: 조건부 리스트 처리

```typescript
// 환경에 따른 서브넷 선택
const isProd = new CfnCondition(this, "IsProd", {
  expression: Fn.equals(Fn.ref("Environment"), "production"),
});

const subnetIds = Fn.conditionIf(
  isProd,
  Fn.join(",", vpc.privateSubnets.map(s => s.subnetId)),
  Fn.join(",", vpc.publicSubnets.map(s => s.subnetId))
);
```

## 예방 방법

### 1. 타입 체킹 강화

```typescript
// Token 여부 확인
import { Token } from "aws-cdk-lib";

if (Token.isUnresolved(someValue)) {
  // CloudFormation 함수 사용
  return Fn.join(",", someValue);
} else {
  // 일반 JavaScript 메서드 사용
  return someValue.join(",");
}
```

### 2. 헬퍼 함수 생성

```typescript
// 유틸리티 함수
export class CloudFormationUtils {
  static joinTokenArray(array: string[]): string {
    return Fn.join(",", array);
  }

  static splitTokenString(str: string): string[] {
    return Fn.split(",", str);
  }

  static selectFromArray(array: string[], index: number): string {
    return Fn.select(index, array);
  }
}
```

### 3. ESLint 규칙 추가

```json
// .eslintrc.json
{
  "rules": {
    "no-restricted-syntax": [
      "error",
      {
        "selector": "CallExpression[callee.property.name='join'][arguments.length=1]",
        "message": "Use Fn.join() for CloudFormation tokens"
      }
    ]
  }
}
```

## 디버깅 팁

### 토큰 값 확인
```typescript
// 개발 시 토큰 내용 확인
console.log("Token value:", Token.asString(someToken));
console.log("Is token:", Token.isUnresolved(someToken));

// CloudFormation 템플릿에서 확인
new CfnOutput(this, "DebugOutput", {
  value: someToken,
  description: "Debug: Token value",
});
```

### 생성된 템플릿 확인
```bash
# CDK synth로 생성된 템플릿 확인
cdk synth --all

# 특정 스택의 템플릿 확인
cat cdk.out/MyStack.template.json | jq '.Outputs'
```

## 관련 CloudFormation 함수

| 함수 | 용도 | 예시 |
|------|------|------|
| `Fn.join()` | 배열을 문자열로 결합 | `Fn.join(",", array)` |
| `Fn.split()` | 문자열을 배열로 분할 | `Fn.split(",", string)` |
| `Fn.select()` | 배열에서 원소 선택 | `Fn.select(0, array)` |
| `Fn.length()` | 배열 길이 | `Fn.length(array)` |
| `Fn.getAzs()` | 가용 영역 목록 | `Fn.getAzs()` |

## 참고 자료

- [AWS CDK Tokens](https://docs.aws.amazon.com/cdk/v2/guide/tokens.html)
- [CloudFormation Intrinsic Functions](https://docs.aws.amazon.com/AWSCloudFormation/latest/UserGuide/intrinsic-function-reference.html)
- [CDK Fn Class](https://docs.aws.amazon.com/cdk/api/v2/docs/aws-cdk-lib.Fn.html)