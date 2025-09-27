# Private Subnet Import: CloudFormation Export 배열 처리

## 문제 상황

CloudFormation Export/Import를 통해 Private Subnet 정보를 전달할 때, 배열을 직접 전달할 수 없어 발생하는 처리 문제입니다.

### 증상
- CloudFormation Export에서 배열 타입 지원 안 함
- 복수 서브넷 ID를 단일 스택에서 다른 스택으로 전달 불가
- comma-separated string을 배열로 변환하는 과정 필요

### 제약사항
```typescript
// ❌ CloudFormation Export는 배열을 직접 지원하지 않음
new CfnOutput(this, "SubnetIds", {
  value: this.privateSubnets.map(s => s.subnetId), // 오류
  exportName: "MyPrivateSubnetIds",
});
```

## 근본 원인

### CloudFormation Export 제한사항
1. **스칼라 값만 지원**: 문자열, 숫자만 export 가능
2. **배열/객체 미지원**: 복합 데이터 타입 전달 불가
3. **단일 스택 제약**: 하나의 export name당 하나의 값

### CDK의 타입 시스템
- TypeScript에서는 `ec2.ISubnet[]` 배열 타입
- CloudFormation에서는 문자열 값만 처리 가능
- 런타임 변환 로직 필요

## 해결 방법

### 1. Core 스택에서 Export (Comma-separated String)

```typescript
// lib/common/vpc-stack.ts
export class VpcStack extends Stack {
  public readonly privateSubnets: ec2.ISubnet[];

  constructor(scope: Construct, id: string, props: StackProps) {
    super(scope, id, props);

    // Private 서브넷 생성
    const privateSubnet1 = new ec2.CfnSubnet(this, "PrivateSubnet1", {
      vpcId: this.vpc.vpcId,
      cidrBlock: "10.0.64.0/20",
      availabilityZone: "ap-northeast-2a",
    });

    const privateSubnet2 = new ec2.CfnSubnet(this, "PrivateSubnet2", {
      vpcId: this.vpc.vpcId,
      cidrBlock: "10.0.80.0/20",
      availabilityZone: "ap-northeast-2c",
    });

    // ISubnet 래퍼 생성
    this.privateSubnets = [
      ec2.Subnet.fromSubnetAttributes(this, "PrivateSubnetRef1", {
        subnetId: privateSubnet1.ref,
        availabilityZone: "ap-northeast-2a",
      }),
      ec2.Subnet.fromSubnetAttributes(this, "PrivateSubnetRef2", {
        subnetId: privateSubnet2.ref,
        availabilityZone: "ap-northeast-2c",
      }),
    ];

    // CloudFormation Export (Comma-separated String)
    new CfnOutput(this, "PrivateSubnetIds", {
      value: this.privateSubnets.map(s => s.subnetId).join(","),
      description: "Private Subnet IDs",
      exportName: "MyPrivateSubnetIds",
    });
  }
}
```

### 2. CoreImports 클래스에서 Import 및 변환

```typescript
// lib/common/core-imports.ts
import { Fn } from "aws-cdk-lib";
import { aws_ec2 as ec2 } from "aws-cdk-lib";
import { Construct } from "constructs";

export class CoreImports {
  readonly privateSubnetIds: string;

  constructor() {
    // CloudFormation Export에서 comma-separated string import
    this.privateSubnetIds = Fn.importValue("MyPrivateSubnetIds");
  }

  /**
   * Private Subnets를 가져옵니다
   */
  getPrivateSubnets(scope: Construct): ec2.ISubnet[] {
    // Fn.split을 사용하여 comma-separated string을 배열로 변환
    const subnetIds = Fn.split(",", this.privateSubnetIds);

    // 각 subnet ID에 대해 ISubnet 객체 생성
    return [
      ec2.Subnet.fromSubnetId(
        scope,
        "ImportedPrivateSubnet1",
        Fn.select(0, subnetIds)
      ),
      ec2.Subnet.fromSubnetId(
        scope,
        "ImportedPrivateSubnet2",
        Fn.select(1, subnetIds)
      ),
    ];
  }

  /**
   * 특정 인덱스의 Private Subnet을 가져옵니다
   */
  getPrivateSubnet(scope: Construct, index: number, id?: string): ec2.ISubnet {
    const subnetIds = Fn.split(",", this.privateSubnetIds);
    return ec2.Subnet.fromSubnetId(
      scope,
      id || `ImportedPrivateSubnet${index}`,
      Fn.select(index, subnetIds)
    );
  }
}
```

### 3. Project 스택에서 사용

```typescript
// lib/compute/ecs-stack.ts
export class ProjectEcsStack extends Stack {
  constructor(scope: Construct, id: string, props: ProjectEcsStackProps) {
    super(scope, id, props);

    const { coreImports } = props;

    // CoreImports를 통해 Private Subnet 가져오기
    const privateSubnets = coreImports.getPrivateSubnets(this);

    // ECS 서비스에서 사용
    const service = new ecs.FargateService(this, "Service", {
      cluster: this.cluster,
      taskDefinition: this.taskDefinition,
      vpcSubnets: {
        subnets: privateSubnets, // 변환된 ISubnet[] 사용
      },
      assignPublicIp: false,
    });
  }
}
```

## 고급 패턴

### 1. 동적 개수 처리

```typescript
// 가변 개수 서브넷 처리
export class CoreImports {
  getPrivateSubnetsCount(scope: Construct): number {
    const subnetIds = Fn.split(",", this.privateSubnetIds);
    return parseInt(Fn.length(subnetIds).toString());
  }

  getPrivateSubnetsDynamic(scope: Construct, maxCount: number = 4): ec2.ISubnet[] {
    const subnetIds = Fn.split(",", this.privateSubnetIds);
    const subnets: ec2.ISubnet[] = [];

    for (let i = 0; i < maxCount; i++) {
      // 조건부 생성 (서브넷이 존재하는 경우만)
      const condition = new CfnCondition(scope, `HasSubnet${i}`, {
        expression: Fn.conditionNot(
          Fn.equals(Fn.select(i, subnetIds), "")
        ),
      });

      const subnetId = Fn.conditionIf(
        condition,
        Fn.select(i, subnetIds),
        Fn.ref("AWS::NoValue")
      );

      subnets.push(
        ec2.Subnet.fromSubnetId(scope, `PrivateSubnet${i}`, subnetId.toString())
      );
    }

    return subnets;
  }
}
```

### 2. 메타데이터 포함 Export

```typescript
// 서브넷 정보와 AZ 함께 export
new CfnOutput(this, "PrivateSubnetInfo", {
  value: Fn.join("|", [
    this.privateSubnets.map(s => s.subnetId).join(","),
    this.privateSubnets.map(s => s.availabilityZone).join(","),
  ]),
  exportName: "MyPrivateSubnetInfo",
});

// Import 시 분리 처리
export class CoreImports {
  getPrivateSubnetInfo(scope: Construct): Array<{subnet: ec2.ISubnet, az: string}> {
    const info = Fn.split("|", Fn.importValue("MyPrivateSubnetInfo"));
    const subnetIds = Fn.split(",", Fn.select(0, info));
    const azs = Fn.split(",", Fn.select(1, info));

    return [
      {
        subnet: ec2.Subnet.fromSubnetId(scope, "Subnet1", Fn.select(0, subnetIds)),
        az: Fn.select(0, azs).toString(),
      },
      {
        subnet: ec2.Subnet.fromSubnetId(scope, "Subnet2", Fn.select(1, subnetIds)),
        az: Fn.select(1, azs).toString(),
      },
    ];
  }
}
```

## 예방 방법

### 1. 표준화된 Export 네이밍

```typescript
// 일관된 네이밍 규칙
const exports = {
  VPC_ID: "MyVpcId",
  PUBLIC_SUBNET_IDS: "MyPublicSubnetIds",
  PRIVATE_SUBNET_IDS: "MyPrivateSubnetIds",
  DATABASE_SUBNET_IDS: "MyDatabaseSubnetIds",
  SECURITY_GROUP_IDS: "MySecurityGroupIds",
};
```

### 2. 헬퍼 유틸리티 클래스

```typescript
// 재사용 가능한 유틸리티
export class CloudFormationArrayUtils {
  static exportArray(scope: Stack, id: string, values: string[], exportName: string): void {
    new CfnOutput(scope, id, {
      value: values.join(","),
      exportName: exportName,
    });
  }

  static importArray(exportName: string): string[] {
    const importedValue = Fn.importValue(exportName);
    return Fn.split(",", importedValue);
  }

  static selectFromImportedArray(exportName: string, index: number): string {
    const array = this.importArray(exportName);
    return Fn.select(index, array);
  }
}
```

### 3. 타입 안전성 보장

```typescript
// TypeScript 인터페이스로 구조 정의
interface SubnetExport {
  exportName: string;
  count: number;
  availabilityZones: string[];
}

const SUBNET_EXPORTS: Record<string, SubnetExport> = {
  PRIVATE: {
    exportName: "MyPrivateSubnetIds",
    count: 2,
    availabilityZones: ["ap-northeast-2a", "ap-northeast-2c"],
  },
  PUBLIC: {
    exportName: "MyPublicSubnetIds",
    count: 2,
    availabilityZones: ["ap-northeast-2a", "ap-northeast-2c"],
  },
};
```

## 디버깅 팁

### Export 값 확인
```bash
# CloudFormation Export 목록 확인
aws cloudformation list-exports

# 특정 Export 값 확인
aws cloudformation list-exports \
  --query "Exports[?Name=='MyPrivateSubnetIds'].Value"
```

### 생성된 템플릿 확인
```bash
# CDK 합성 후 템플릿 확인
cdk synth ProjectEcsStack

# Import 구문 확인
grep -A 5 -B 5 "Fn::ImportValue" cdk.out/ProjectEcsStack.template.json
```

## 참고 자료

- [CloudFormation Export/Import](https://docs.aws.amazon.com/AWSCloudFormation/latest/UserGuide/using-cfn-stack-exports.html)
- [CDK Fn Class](https://docs.aws.amazon.com/cdk/api/v2/docs/aws-cdk-lib.Fn.html)
- [CloudFormation Intrinsic Functions](https://docs.aws.amazon.com/AWSCloudFormation/latest/UserGuide/intrinsic-function-reference.html)