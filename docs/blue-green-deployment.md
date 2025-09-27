# Blue/Green 배포: CodeDeploy 타겟 그룹 구성 오류

## 문제 상황

ECS Blue/Green 배포 설정 시 CodeDeploy가 새로운 버전을 배포할 수 없는 오류가 발생했습니다.

### 증상
- CodeDeploy 배포 시작 직후 실패
- "Cannot find target group for deployment" 오류
- 트래픽 전환 불가능
- 롤백 메커니즘 작동 안 함

### 에러 예시
```
The deployment failed because no target group was found for the Green environment
Deployment d-XXXXXXXXX failed: The ECS service requires two target groups
```

## 근본 원인

### Blue/Green 배포의 원리
1. **Blue 환경**: 현재 운영 중인 버전 (기존 타겟 그룹)
2. **Green 환경**: 새로 배포할 버전 (새 타겟 그룹)
3. **트래픽 전환**: 검증 후 Blue → Green으로 트래픽 이동
4. **롤백**: 문제 발생 시 Green → Blue로 즉시 복귀

### 문제 발생 이유
- 타겟 그룹을 하나만 생성하여 Green 환경 구성 불가
- CodeDeploy가 트래픽을 전환할 대상 부재
- ALB 리스너 규칙이 단일 타겟 그룹만 참조

## 해결 방법

### 1. 두 개의 타겟 그룹 생성

```typescript
// Blue Target Group (Production)
const blueTargetGroup = new elbv2.ApplicationTargetGroup(this, "BlueTargetGroup", {
  vpc: vpc,
  port: 80,
  protocol: elbv2.ApplicationProtocol.HTTP,
  targetType: elbv2.TargetType.IP,
  healthCheck: {
    path: "/health",
    interval: Duration.seconds(30),
    timeout: Duration.seconds(5),
    healthyThresholdCount: 2,
    unhealthyThresholdCount: 3,
  },
  targetGroupName: "ecs-blue-tg",
});

// Green Target Group (Staging)
const greenTargetGroup = new elbv2.ApplicationTargetGroup(this, "GreenTargetGroup", {
  vpc: vpc,
  port: 80,
  protocol: elbv2.ApplicationProtocol.HTTP,
  targetType: elbv2.TargetType.IP,
  healthCheck: {
    path: "/health",
    interval: Duration.seconds(30),
    timeout: Duration.seconds(5),
    healthyThresholdCount: 2,
    unhealthyThresholdCount: 3,
  },
  targetGroupName: "ecs-green-tg",
});
```

### 2. ALB 리스너 구성

```typescript
// Production Listener (Port 443)
const httpsListener = alb.addListener("HttpsListener", {
  port: 443,
  protocol: elbv2.ApplicationProtocol.HTTPS,
  certificates: [certificate],
  defaultTargetGroups: [blueTargetGroup], // 기본은 Blue
});

// Test Listener (Port 8443) - Green 환경 테스트용
const testListener = alb.addListener("TestListener", {
  port: 8443,
  protocol: elbv2.ApplicationProtocol.HTTPS,
  certificates: [certificate],
  defaultTargetGroups: [greenTargetGroup], // 테스트는 Green
});
```

### 3. ECS 서비스 구성

```typescript
const service = new ecs.FargateService(this, "Service", {
  cluster: cluster,
  taskDefinition: taskDefinition,
  desiredCount: 2,
  deploymentController: {
    type: ecs.DeploymentControllerType.CODE_DEPLOY, // Blue/Green 활성화
  },
});

// Blue Target Group에 초기 연결
service.attachToApplicationTargetGroup(blueTargetGroup);
```

### 4. CodeDeploy 애플리케이션 구성

```typescript
const codeDeployApp = new codedeploy.EcsApplication(this, "CodeDeployApp", {
  applicationName: "ecs-bluegreen-app",
});

const deploymentGroup = new codedeploy.EcsDeploymentGroup(this, "DeploymentGroup", {
  application: codeDeployApp,
  deploymentGroupName: "ecs-deployment-group",
  service: service,
  blueGreenDeploymentConfig: {
    blueTargetGroup: blueTargetGroup,
    greenTargetGroup: greenTargetGroup,
    listener: httpsListener,
    testListener: testListener, // 옵션: Green 환경 사전 테스트
    terminationWaitTime: Duration.minutes(5),
    deploymentApprovalWaitTime: Duration.minutes(0), // 자동 승인
  },
  deploymentConfig: codedeploy.EcsDeploymentConfig.ALL_AT_ONCE,
  autoRollback: {
    failedDeployment: true,
    stoppedDeployment: true,
    deploymentInAlarm: false,
  },
});
```

## 예방 방법

### 1. 설계 단계 체크리스트
- [ ] Blue/Green 타겟 그룹 2개 준비
- [ ] Production/Test 리스너 구성
- [ ] 헬스체크 엔드포인트 구현
- [ ] 롤백 정책 정의

### 2. 배포 전 검증
```bash
# 타겟 그룹 확인
aws elbv2 describe-target-groups \
  --names ecs-blue-tg ecs-green-tg

# 리스너 규칙 확인
aws elbv2 describe-listeners \
  --load-balancer-arn arn:aws:elasticloadbalancing:...

# CodeDeploy 구성 확인
aws deploy get-deployment-group \
  --application-name ecs-bluegreen-app \
  --deployment-group-name ecs-deployment-group
```

### 3. 모니터링 설정
- CloudWatch 알람: 타겟 그룹 헬스체크 실패
- CodeDeploy 알림: 배포 상태 변경
- X-Ray 트레이싱: 트래픽 흐름 추적

## 배포 프로세스

### 1. 새 버전 배포
```bash
# Task Definition 업데이트
aws ecs register-task-definition \
  --family my-app \
  --container-definitions file://task-def.json

# CodeDeploy 배포 시작
aws deploy create-deployment \
  --application-name ecs-bluegreen-app \
  --deployment-group-name ecs-deployment-group \
  --revision file://appspec.yaml
```

### 2. 트래픽 전환 모니터링
```bash
# 배포 상태 확인
aws deploy get-deployment --deployment-id d-XXXXXXXXX

# 타겟 그룹 헬스 확인
aws elbv2 describe-target-health \
  --target-group-arn arn:aws:elasticloadbalancing:...
```

### 3. 롤백 (필요시)
```bash
# 자동 롤백이 설정되어 있지만 수동 롤백 필요시
aws deploy stop-deployment \
  --deployment-id d-XXXXXXXXX \
  --auto-rollback-enabled
```

## 장점

- **무중단 배포**: 트래픽 전환 시 다운타임 없음
- **즉시 롤백**: 문제 발생 시 1분 내 복구
- **사전 검증**: Test 리스너로 Green 환경 테스트
- **점진적 배포**: Canary, Linear 배포 전략 지원

## 참고 자료

- [AWS CodeDeploy Blue/Green Deployments](https://docs.aws.amazon.com/codedeploy/latest/userguide/deployment-groups-ecs-blue-green.html)
- [ECS Blue/Green Deployment](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/deployment-type-bluegreen.html)
- [ALB Target Groups](https://docs.aws.amazon.com/elasticloadbalancing/latest/application/load-balancer-target-groups.html)