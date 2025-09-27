# ECS와 RDS 연결: 보안 및 인증 정보 관리

## 문제 상황

ECS Task가 RDS 데이터베이스에 안전하게 접근하기 위한 인증 정보와 연결 정보를 전달하는 방법에 대한 설계가 필요했습니다.

### 요구사항
- 데이터베이스 인증 정보 보안 관리
- 동적 엔드포인트 정보 전달
- 최소 권한 원칙 적용
- 환경별 구성 분리

## 해결 방법

### 1. RDS 스택에서 Secrets Manager 생성

```typescript
// lib/data/rds-stack.ts
export class ProjectRdsStack extends Stack {
  public readonly database: rds.DatabaseInstance;
  public readonly databaseSecret: secretsmanager.Secret;

  constructor(scope: Construct, id: string, props: ProjectRdsStackProps) {
    super(scope, id, props);

    // DB 자격 증명을 위한 Secrets Manager 시크릿 생성
    this.databaseSecret = new secretsmanager.Secret(this, "ProjectDbSecret", {
      description: `RDS credentials for ${props.project}`,
      generateSecretString: {
        secretStringTemplate: JSON.stringify({ username: "admin" }),
        generateStringKey: "password",
        excludeCharacters: '"@/\\',
        includeSpace: false,
        passwordLength: 16,
      },
    });

    // RDS 인스턴스 생성
    this.database = new rds.DatabaseInstance(this, "ProjectDatabase", {
      engine: rds.DatabaseInstanceEngine.mariaDb({
        version: rds.MariaDbEngineVersion.VER_11_4_5,
      }),
      credentials: rds.Credentials.fromSecret(this.databaseSecret),
      // ... 기타 설정
    });

    // CloudFormation Export로 연결 정보 공유
    new CfnOutput(this, "DatabaseEndpoint", {
      value: this.database.instanceEndpoint.hostname,
      exportName: "ProjectDatabaseEndpoint",
    });

    new CfnOutput(this, "DatabasePort", {
      value: this.database.instanceEndpoint.port.toString(),
      exportName: "ProjectDatabasePort",
    });

    new CfnOutput(this, "DatabaseSecretArn", {
      value: this.databaseSecret.secretArn,
      exportName: "ProjectDatabaseSecretArn",
    });
  }
}
```

### 2. ECS 스택에서 연결 정보 Import

```typescript
// lib/compute/ecs-stack.ts
export class ProjectEcsStack extends Stack {
  constructor(scope: Construct, id: string, props: ProjectEcsStackProps) {
    super(scope, id, props);

    // CloudFormation Export에서 RDS 정보 가져오기
    const databaseEndpoint = Fn.importValue("ProjectDatabaseEndpoint");
    const databasePort = Fn.importValue("ProjectDatabasePort");

    // Secrets Manager 권한 부여
    props.databaseSecret.grantRead(this.apiTaskDefinition.taskRole);

    // 컨테이너 정의
    const apiContainer = this.apiTaskDefinition.addContainer("ApiContainer", {
      image: ecs.ContainerImage.fromRegistry("node:20.9.0-alpine"),
      environment: {
        // 환경변수로 연결 정보 전달
        DB_HOST: databaseEndpoint,
        DB_PORT: databasePort,
        DB_NAME: "project_platform",
        NODE_ENV: "production",
      },
      secrets: {
        // Secrets Manager에서 인증 정보 주입
        DB_USERNAME: ecs.Secret.fromSecretsManager(props.databaseSecret, "username"),
        DB_PASSWORD: ecs.Secret.fromSecretsManager(props.databaseSecret, "password"),
      },
    });
  }
}
```

### 3. 네트워크 보안 구성

```typescript
// lib/common/security-group-stack.ts
export class SecurityGroupStack extends Stack {
  constructor(scope: Construct, id: string, props: SecurityGroupStackProps) {
    super(scope, id, props);

    // ECS Security Group
    const ecsSecurityGroup = new ec2.SecurityGroup(this, "EcsSecurityGroup", {
      vpc: props.vpc,
      description: "Security group for ECS tasks",
      allowAllOutbound: true,
    });

    // RDS Security Group
    const rdsSecurityGroup = new ec2.SecurityGroup(this, "RdsSecurityGroup", {
      vpc: props.vpc,
      description: "Security group for RDS database",
      allowAllOutbound: false,
    });

    // ECS → RDS 연결 허용 (3306: MariaDB)
    rdsSecurityGroup.addIngressRule(
      ecsSecurityGroup,
      ec2.Port.tcp(3306),
      "Allow ECS tasks to access RDS"
    );
  }
}
```

## 보안 모범 사례

### 1. IAM 역할 최소 권한 설정

```typescript
// ECS Task Role에 필요한 권한만 부여
const taskRole = new iam.Role(this, "EcsTaskRole", {
  assumedBy: new iam.ServicePrincipal("ecs-tasks.amazonaws.com"),
  inlinePolicies: {
    SecretsManagerAccess: new iam.PolicyDocument({
      statements: [
        new iam.PolicyStatement({
          actions: ["secretsmanager:GetSecretValue"],
          resources: [databaseSecret.secretArn],
        }),
      ],
    }),
  },
});
```

### 2. 시크릿 로테이션 설정

```typescript
// Secrets Manager 자동 로테이션
new secretsmanager.RotationSchedule(this, "DatabaseRotation", {
  secret: this.databaseSecret,
  rotationLambda: secretsmanager.RotationMultiUserScheme.mariaDbMultiUser({
    vpc: props.vpc,
    subnetGroup: props.databaseSubnetGroup,
    securityGroup: props.rotationSecurityGroup,
  }),
  automaticallyAfter: Duration.days(30),
});
```

### 3. 연결 풀링 및 암호화

```javascript
// 애플리케이션 코드에서 연결 관리
const mysql = require('mysql2/promise');
const AWS = require('aws-sdk');

class DatabaseConnection {
  constructor() {
    this.secretsManager = new AWS.SecretsManager();
    this.pool = null;
  }

  async getCredentials() {
    const secretValue = await this.secretsManager.getSecretValue({
      SecretId: process.env.DB_SECRET_ARN
    }).promise();

    return JSON.parse(secretValue.SecretString);
  }

  async getConnection() {
    if (!this.pool) {
      const credentials = await this.getCredentials();

      this.pool = mysql.createPool({
        host: process.env.DB_HOST,
        port: process.env.DB_PORT,
        user: credentials.username,
        password: credentials.password,
        database: process.env.DB_NAME,
        connectionLimit: 10,
        ssl: {
          rejectUnauthorized: true,
        },
        acquireTimeout: 60000,
        timeout: 60000,
      });
    }

    return this.pool;
  }
}
```

## 환경별 구성 관리

### 1. 개발/운영 환경 분리

```typescript
// lib/types/environment.ts
export interface EnvironmentConfig {
  rds: {
    instanceClass: ec2.InstanceClass;
    instanceSize: ec2.InstanceSize;
    multiAz: boolean;
    deletionProtection: boolean;
  };
  ecs: {
    desiredCount: number;
    cpu: number;
    memory: number;
  };
}

export const environmentConfigs: Record<string, EnvironmentConfig> = {
  development: {
    rds: {
      instanceClass: ec2.InstanceClass.T4G,
      instanceSize: ec2.InstanceSize.MICRO,
      multiAz: false,
      deletionProtection: false,
    },
    ecs: {
      desiredCount: 1,
      cpu: 256,
      memory: 512,
    },
  },
  production: {
    rds: {
      instanceClass: ec2.InstanceClass.R6G,
      instanceSize: ec2.InstanceSize.LARGE,
      multiAz: true,
      deletionProtection: true,
    },
    ecs: {
      desiredCount: 3,
      cpu: 1024,
      memory: 2048,
    },
  },
};
```

### 2. 연결 문자열 구성

```typescript
// 애플리케이션에서 사용할 헬퍼 클래스
export class DatabaseConfig {
  static async getConnectionString(): Promise<string> {
    const credentials = await this.getCredentialsFromSecretsManager();

    return `mysql://${credentials.username}:${credentials.password}@${process.env.DB_HOST}:${process.env.DB_PORT}/${process.env.DB_NAME}?ssl=true&charset=utf8mb4`;
  }

  static getPoolConfig() {
    return {
      min: parseInt(process.env.DB_POOL_MIN || '2'),
      max: parseInt(process.env.DB_POOL_MAX || '10'),
      acquireTimeoutMillis: 60000,
      createTimeoutMillis: 30000,
      destroyTimeoutMillis: 5000,
      idleTimeoutMillis: 30000,
      reapIntervalMillis: 1000,
      createRetryIntervalMillis: 100,
    };
  }
}
```

## 모니터링 및 로깅

### 1. CloudWatch 메트릭

```typescript
// RDS 커넥션 모니터링
new cloudwatch.Alarm(this, "DatabaseConnections", {
  metric: this.database.metricDatabaseConnections(),
  threshold: 80,
  evaluationPeriods: 2,
  alarmDescription: "High database connection count",
});

// ECS Task 실패 모니터링
new cloudwatch.Alarm(this, "EcsTaskFailures", {
  metric: this.apiService.metricCpuUtilization(),
  threshold: 90,
  evaluationPeriods: 3,
});
```

### 2. 연결 로깅

```javascript
// 애플리케이션 로깅
const logger = require('winston');

class DatabaseLogger {
  static logConnection(event, details) {
    logger.info('Database connection event', {
      event,
      details,
      timestamp: new Date().toISOString(),
      service: process.env.SERVICE_TYPE,
    });
  }

  static logError(error, query) {
    logger.error('Database error', {
      error: error.message,
      code: error.code,
      query: query?.substring(0, 100),
      timestamp: new Date().toISOString(),
    });
  }
}
```

## 트러블슈팅

### 1. 연결 실패 진단

```bash
# ECS Task 로그 확인
aws logs get-log-events \
  --log-group-name /ecs/project-api \
  --log-stream-name ecs/api-container/12345

# RDS 연결 상태 확인
aws rds describe-db-instances \
  --db-instance-identifier project-db

# Secrets Manager 값 확인
aws secretsmanager get-secret-value \
  --secret-id project-db-secret
```

### 2. 네트워크 연결 테스트

```bash
# ECS Task에서 RDS 연결 테스트
aws ecs execute-command \
  --cluster project-cluster \
  --task TASK_ID \
  --container api-container \
  --interactive \
  --command "/bin/sh"

# 컨테이너 내부에서
telnet $DB_HOST $DB_PORT
mysql -h $DB_HOST -P $DB_PORT -u $DB_USERNAME -p$DB_PASSWORD
```

## 참고 자료

- [AWS Secrets Manager](https://docs.aws.amazon.com/secretsmanager/latest/userguide/intro.html)
- [ECS Secrets Management](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/specifying-sensitive-data.html)
- [RDS Security Best Practices](https://docs.aws.amazon.com/AmazonRDS/latest/UserGuide/CHAP_BestPractices.Security.html)
- [VPC Security Groups](https://docs.aws.amazon.com/vpc/latest/userguide/VPC_SecurityGroups.html)