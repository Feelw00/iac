# 기타 이슈: EC2 OS 버전, 협업, 배포 자동화

## 1. EC2 인스턴스 OS Latest 버전 사용 시 인스턴스 재생성 이슈

### 문제 상황
EC2 인스턴스에서 "latest" AMI를 사용할 때, 새로운 AMI 버전이 출시되면 CDK 배포 시 인스턴스가 재생성되는 문제가 발생했습니다.

#### 증상
- 정기 배포 시 예기치 않은 인스턴스 교체
- 데이터 손실 및 다운타임 발생
- Elastic IP 재할당 필요

### 근본 원인
```typescript
// 문제가 되는 코드
const instance = new ec2.Instance(this, "BastionHost", {
  instanceType: ec2.InstanceType.of(ec2.InstanceClass.T3, ec2.InstanceSize.MICRO),
  machineImage: ec2.MachineImage.latestAmazonLinux2(), // 문제: latest 사용
  vpc: vpc,
});
```

### 해결 방법

#### 방법 1: 특정 AMI ID 고정
```typescript
const instance = new ec2.Instance(this, "BastionHost", {
  instanceType: ec2.InstanceType.of(ec2.InstanceClass.T3, ec2.InstanceSize.MICRO),
  machineImage: ec2.MachineImage.genericLinux({
    "ap-northeast-2": "ami-0c76973fbe0ee100c", // 특정 AMI ID 사용
  }),
  vpc: vpc,
});
```

#### 방법 2: 환경변수로 관리
```typescript
const amiId = process.env.BASTION_AMI_ID || "ami-0c76973fbe0ee100c";
const instance = new ec2.Instance(this, "BastionHost", {
  machineImage: ec2.MachineImage.genericLinux({
    [this.region]: amiId,
  }),
});
```

#### 방법 3: Parameter Store 활용
```typescript
const amiParameter = ssm.StringParameter.fromStringParameterName(
  this,
  "AmiParameter",
  "/aws/service/ami-amazon-linux-latest/amzn2-ami-hvm-x86_64-gp2"
);

const instance = new ec2.Instance(this, "BastionHost", {
  machineImage: ec2.MachineImage.genericLinux({
    [this.region]: amiParameter.stringValue,
  }),
});
```

---

## 2. 협업을 위한 아키텍처 개선 과정

### 문제 상황
팀 환경에서 인프라 코드 관리 시 여러 개발자가 동시에 작업할 때 발생하는 충돌과 일관성 문제입니다.

#### 주요 문제점
- 개발자별 다른 AWS 계정/리전 사용
- 환경변수 및 시크릿 관리 복잡성
- 스택 간 의존성으로 인한 배포 순서 문제
- 코드 충돌 및 리소스 네이밍 충돌

### 해결 방법

#### 1. 환경별 분리 및 표준화
```typescript
// lib/types/environment.ts
export interface DeploymentEnvironment {
  name: string;
  account: string;
  region: string;
  resourcePrefix: string;
}

export const environments: Record<string, DeploymentEnvironment> = {
  lucas: {
    name: "lucas-dev",
    account: "123456789012",
    region: "ap-northeast-2",
    resourcePrefix: "lucas",
  },
  kim: {
    name: "kim-dev",
    account: "123456789013",
    region: "ap-northeast-2",
    resourcePrefix: "kim",
  },
  staging: {
    name: "staging",
    account: "123456789014",
    region: "ap-northeast-2",
    resourcePrefix: "staging",
  },
  production: {
    name: "production",
    account: "123456789015",
    region: "ap-northeast-2",
    resourcePrefix: "prod",
  },
};
```

#### 2. 개발자별 환경 구성
```bash
# 개발자별 .envrc.private 설정
echo "export CDK_ENVIRONMENT=lucas" >> .envrc.private
echo "export AWS_ACCOUNT_ID=123456789012" >> .envrc.private
echo "export AWS_DEFAULT_REGION=ap-northeast-2" >> .envrc.private
```

#### 3. 리소스 네이밍 표준화
```typescript
// lib/common/naming.ts
export class ResourceNaming {
  constructor(private environment: string, private resourcePrefix: string) {}

  stack(name: string): string {
    return `${this.resourcePrefix}-${name}-stack`;
  }

  resource(type: string, name: string): string {
    return `${this.resourcePrefix}-${type}-${name}`;
  }

  export(name: string): string {
    return `${this.resourcePrefix}${name}`;
  }
}

// 사용 예시
const naming = new ResourceNaming(envConfig.name, envConfig.resourcePrefix);
const vpcStack = new VpcStack(app, naming.stack("vpc"), { env });
```

#### 4. Git 워크플로우 개선
```yaml
# .github/workflows/deploy.yml
name: Deploy Infrastructure
on:
  push:
    branches: [main]
  pull_request:
    branches: [main]

jobs:
  deploy:
    runs-on: ubuntu-latest
    strategy:
      matrix:
        environment: [staging, production]

    steps:
      - uses: actions/checkout@v3

      - name: Setup Node.js
        uses: actions/setup-node@v3
        with:
          node-version: '18'

      - name: Install dependencies
        run: npm ci

      - name: Build
        run: npm run build

      - name: CDK Synth
        run: npx cdk synth --all
        env:
          CDK_ENVIRONMENT: ${{ matrix.environment }}

      - name: CDK Deploy
        if: github.ref == 'refs/heads/main'
        run: npx cdk deploy --all --require-approval never
        env:
          CDK_ENVIRONMENT: ${{ matrix.environment }}
          AWS_ACCESS_KEY_ID: ${{ secrets.AWS_ACCESS_KEY_ID }}
          AWS_SECRET_ACCESS_KEY: ${{ secrets.AWS_SECRET_ACCESS_KEY }}
```

---

## 3. 배포 자동화를 통한 컨테이너 이미지와 Task Definition 생성

### 문제 상황
ECS 배포 시 컨테이너 이미지 빌드, ECR 푸시, Task Definition 업데이트를 수동으로 처리하는 비효율성과 실수 가능성이 있었습니다.

### 해결 방법

#### 1. CDK Asset을 활용한 자동 빌드
```typescript
// lib/compute/ecs-stack.ts
import { DockerImageAsset } from "aws-cdk-lib/aws-ecr-assets";

export class ProjectEcsStack extends Stack {
  constructor(scope: Construct, id: string, props: ProjectEcsStackProps) {
    super(scope, id, props);

    // Docker 이미지 자동 빌드 및 ECR 푸시
    const appImage = new DockerImageAsset(this, "AppImage", {
      directory: path.join(__dirname, "../../app"), // Dockerfile이 있는 디렉토리
      file: "Dockerfile", // Dockerfile 이름
      buildArgs: {
        NODE_ENV: "production",
        APP_VERSION: process.env.APP_VERSION || "latest",
      },
    });

    // Task Definition에서 빌드된 이미지 사용
    const apiContainer = this.apiTaskDefinition.addContainer("ApiContainer", {
      image: ecs.ContainerImage.fromDockerImageAsset(appImage),
      // ... 기타 설정
    });
  }
}
```

#### 2. GitHub Actions 기반 CI/CD
```yaml
# .github/workflows/deploy-app.yml
name: Deploy Application
on:
  push:
    branches: [main]
    paths: ['app/**', 'lib/**']

jobs:
  build-and-deploy:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v3

      - name: Configure AWS credentials
        uses: aws-actions/configure-aws-credentials@v2
        with:
          aws-access-key-id: ${{ secrets.AWS_ACCESS_KEY_ID }}
          aws-secret-access-key: ${{ secrets.AWS_SECRET_ACCESS_KEY }}
          aws-region: ap-northeast-2

      - name: Login to Amazon ECR
        id: login-ecr
        uses: aws-actions/amazon-ecr-login@v1

      - name: Build, tag, and push image to Amazon ECR
        env:
          ECR_REGISTRY: ${{ steps.login-ecr.outputs.registry }}
          ECR_REPOSITORY: project-api
          IMAGE_TAG: ${{ github.sha }}
        run: |
          docker build -t $ECR_REGISTRY/$ECR_REPOSITORY:$IMAGE_TAG ./app
          docker push $ECR_REGISTRY/$ECR_REPOSITORY:$IMAGE_TAG

      - name: Deploy to Amazon ECS
        env:
          IMAGE_URI: ${{ steps.login-ecr.outputs.registry }}/project-api:${{ github.sha }}
        run: |
          # Task Definition 업데이트
          aws ecs register-task-definition \
            --family project-api-task \
            --container-definitions '[{
              "name": "api-container",
              "image": "'$IMAGE_URI'",
              "essential": true,
              "portMappings": [{"containerPort": 3000}]
            }]'

          # ECS 서비스 업데이트
          aws ecs update-service \
            --cluster project-cluster \
            --service project-api-service \
            --force-new-deployment
```

#### 3. CodePipeline을 활용한 완전 자동화
```typescript
// lib/cicd/pipeline-stack.ts
import * as codepipeline from "aws-cdk-lib/aws-codepipeline";
import * as codebuild from "aws-cdk-lib/aws-codebuild";

export class PipelineStack extends Stack {
  constructor(scope: Construct, id: string, props: StackProps) {
    super(scope, id, props);

    // Source Stage
    const sourceOutput = new codepipeline.Artifact();
    const sourceAction = new codepipeline_actions.GitHubSourceAction({
      actionName: "GitHub_Source",
      owner: "your-username",
      repo: "your-repo",
      branch: "main",
      oauthToken: SecretValue.secretsManager("github-token"),
      output: sourceOutput,
    });

    // Build Stage
    const buildProject = new codebuild.PipelineProject(this, "BuildProject", {
      buildSpec: codebuild.BuildSpec.fromObject({
        version: "0.2",
        phases: {
          pre_build: {
            commands: [
              "echo Logging in to Amazon ECR...",
              "aws ecr get-login-password --region $AWS_DEFAULT_REGION | docker login --username AWS --password-stdin $AWS_ACCOUNT_ID.dkr.ecr.$AWS_DEFAULT_REGION.amazonaws.com",
            ],
          },
          build: {
            commands: [
              "echo Build started on `date`",
              "echo Building the Docker image...",
              "docker build -t $IMAGE_REPO_NAME:$IMAGE_TAG .",
              "docker tag $IMAGE_REPO_NAME:$IMAGE_TAG $AWS_ACCOUNT_ID.dkr.ecr.$AWS_DEFAULT_REGION.amazonaws.com/$IMAGE_REPO_NAME:$IMAGE_TAG",
            ],
          },
          post_build: {
            commands: [
              "echo Build completed on `date`",
              "echo Pushing the Docker image...",
              "docker push $AWS_ACCOUNT_ID.dkr.ecr.$AWS_DEFAULT_REGION.amazonaws.com/$IMAGE_REPO_NAME:$IMAGE_TAG",
            ],
          },
        },
        artifacts: {
          files: ["imagedefinitions.json"],
        },
      }),
      environment: {
        buildImage: codebuild.LinuxBuildImage.STANDARD_5_0,
        privileged: true,
      },
    });

    // Deploy Stage
    const deployAction = new codepipeline_actions.EcsDeployAction({
      actionName: "ECS_Deploy",
      service: ecsService,
      input: buildOutput,
    });

    // Pipeline 구성
    new codepipeline.Pipeline(this, "Pipeline", {
      stages: [
        {
          stageName: "Source",
          actions: [sourceAction],
        },
        {
          stageName: "Build",
          actions: [buildAction],
        },
        {
          stageName: "Deploy",
          actions: [deployAction],
        },
      ],
    });
  }
}
```

#### 4. 로컬 개발 환경 스크립트
```bash
#!/bin/bash
# scripts/deploy-local.sh

set -e

PROJECT_NAME="project"
REGION="ap-northeast-2"
ACCOUNT_ID=$(aws sts get-caller-identity --query Account --output text)
ECR_URI="$ACCOUNT_ID.dkr.ecr.$REGION.amazonaws.com"

echo "🚀 Starting local deployment..."

# ECR 로그인
echo "📝 Logging in to ECR..."
aws ecr get-login-password --region $REGION | docker login --username AWS --password-stdin $ECR_URI

# 이미지 빌드
echo "🔨 Building Docker image..."
docker build -t $PROJECT_NAME:latest ./app

# 이미지 태깅
echo "🏷️  Tagging image..."
docker tag $PROJECT_NAME:latest $ECR_URI/$PROJECT_NAME:latest

# ECR 푸시
echo "📤 Pushing to ECR..."
docker push $ECR_URI/$PROJECT_NAME:latest

# ECS 서비스 업데이트
echo "🔄 Updating ECS service..."
aws ecs update-service \
  --cluster $PROJECT_NAME-cluster \
  --service $PROJECT_NAME-api-service \
  --force-new-deployment

echo "✅ Deployment completed!"
```

### 모니터링 및 롤백
```typescript
// CloudWatch 알람 설정
const deploymentAlarm = new cloudwatch.Alarm(this, "DeploymentFailureAlarm", {
  metric: ecsService.metricCpuUtilization(),
  threshold: 90,
  evaluationPeriods: 2,
  alarmDescription: "ECS service CPU too high after deployment",
});

// 자동 롤백 설정
const deploymentConfig = new codedeploy.EcsDeploymentConfig(this, "BlueGreenConfig", {
  trafficRouting: codedeploy.TrafficRouting.timeBasedCanary({
    interval: Duration.minutes(5),
    percentage: 20,
  }),
  autoRollback: {
    failedDeployment: true,
    stoppedDeployment: true,
    deploymentInAlarm: true,
  },
});
```

## 참고 자료

- [AWS CDK Docker Assets](https://docs.aws.amazon.com/cdk/v2/guide/assets.html#assets_docker)
- [ECS Blue/Green Deployments](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/deployment-type-bluegreen.html)
- [CodePipeline for ECS](https://docs.aws.amazon.com/codepipeline/latest/userguide/tutorials-ecs-ecr-codedeploy.html)
- [GitHub Actions for AWS](https://github.com/aws-actions)