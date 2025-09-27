import { Stack, StackProps, CfnOutput, Duration, Fn } from "aws-cdk-lib";
import {
  aws_ec2 as ec2,
  aws_ecs as ecs,
  aws_logs as logs,
  aws_secretsmanager as secretsmanager,
  aws_elasticloadbalancingv2 as elbv2,
  aws_iam as iam,
} from "aws-cdk-lib";
import { Construct } from "constructs";
import { CoreImports } from "../common/core-imports";

interface ProjectEcsStackProps extends StackProps {
  project: string;
  coreImports: CoreImports;
  apiLogGroup: logs.LogGroup;
  workerLogGroup: logs.LogGroup;
  adminLogGroup: logs.LogGroup;
  databaseSecret: secretsmanager.Secret;
  apiTargetGroup: elbv2.ApplicationTargetGroup;
  workerTargetGroup: elbv2.ApplicationTargetGroup;
  adminTargetGroup: elbv2.ApplicationTargetGroup;
}

export class ProjectEcsStack extends Stack {
  public readonly cluster: ecs.Cluster;
  public readonly apiTaskDefinition: ecs.FargateTaskDefinition;
  public readonly workerTaskDefinition: ecs.FargateTaskDefinition;
  public readonly adminTaskDefinition: ecs.FargateTaskDefinition;
  public readonly apiService: ecs.FargateService;
  public readonly workerService: ecs.FargateService;
  public readonly adminService: ecs.FargateService;

  constructor(scope: Construct, id: string, props: ProjectEcsStackProps) {
    super(scope, id, props);

    const {
      project,
      coreImports,
      apiLogGroup,
      workerLogGroup,
      adminLogGroup,
      databaseSecret,
      apiTargetGroup,
      workerTargetGroup,
      adminTargetGroup,
    } = props;

    // Import Core Infrastructure
    // #########################################################
    const vpc = coreImports.getVpc(this);
    const privateSubnets = coreImports.getPrivateSubnets(this);
    const ecsSecurityGroup = coreImports.getEcsSecurityGroup(this);
    // #########################################################

    // Import RDS Endpoint from CloudFormation Export
    // #########################################################
    const databaseEndpoint = Fn.importValue("ProjectDatabaseEndpoint");
    const databasePort = Fn.importValue("ProjectDatabasePort");
    // #########################################################

    // Import Base IAM roles from Core stack
    // #########################################################
    const baseTaskExecutionRoleArn = Fn.importValue("BaseEcsTaskExecutionRoleArn");
    const baseTaskRoleArn = Fn.importValue("BaseEcsTaskRoleArn");
    const taskExecutionRole = iam.Role.fromRoleArn(this, "ImportedTaskExecutionRole", baseTaskExecutionRoleArn);
    const taskRole = iam.Role.fromRoleArn(this, "ImportedTaskRole", baseTaskRoleArn);
    // #########################################################

    // ECS Cluster 생성
    // #########################################################
    this.cluster = new ecs.Cluster(this, "EcsCluster", {
      clusterName: `${project}-cluster`,
      vpc: vpc,
      containerInsights: true, // CloudWatch Container Insights 활성화
    });
    // #########################################################

    // ECS 클러스터 조회 권한
    // #########################################################
    taskRole.addToPrincipalPolicy(new iam.PolicyStatement({
      sid: "AllowDescribeCluster",
      effect: iam.Effect.ALLOW,
      actions: ["ecs:DescribeClusters"],
      resources: [this.cluster.clusterArn],
    }));
    // #########################################################

    // Task Definition 생성
    // #########################################################
    // API
    this.apiTaskDefinition = new ecs.FargateTaskDefinition(this, "ApiTaskDefinition", {
      memoryLimitMiB: 1024, // 1GB
      cpu: 512, // 0.5 vCPU
      family: `${project}-api-task-definition`,
      executionRole: taskExecutionRole,
      taskRole: taskRole,
    });
    // Worker
    this.workerTaskDefinition = new ecs.FargateTaskDefinition(this, "WorkerTaskDefinition", {
      memoryLimitMiB: 1024, // 1GB
      cpu: 512, // 0.5 vCPU
      family: `${project}-worker-task-definition`,
      executionRole: taskExecutionRole,
      taskRole: taskRole,
    });
    // Admin
    this.adminTaskDefinition = new ecs.FargateTaskDefinition(this, "AdminTaskDefinition", {
      memoryLimitMiB: 1024, // 1GB
      cpu: 512, // 0.5 vCPU
      family: `${project}-admin-task-definition`,
      executionRole: taskExecutionRole,
      taskRole: taskRole,
    });
    // #########################################################

    // DB Secret에 대한 읽기 권한 부여
    // #########################################################
    databaseSecret.grantRead(this.apiTaskDefinition.taskRole);
    databaseSecret.grantRead(this.workerTaskDefinition.taskRole);
    databaseSecret.grantRead(this.adminTaskDefinition.taskRole);
    // #########################################################

    // Containers 정의
    // #########################################################
    // API
    const apiContainer = this.apiTaskDefinition.addContainer("ApiContainer", {
      image: ecs.ContainerImage.fromRegistry("node:20.9.0-alpine"),
      containerName: `${project}-api-container`,
      logging: ecs.LogDriver.awsLogs({
        streamPrefix: `${project}-api`,
        logGroup: apiLogGroup,
      }),
      environment: {
        PORT: "3000",
        NODE_ENV: "development",
        SERVICE_TYPE: "api",
        DB_HOST: databaseEndpoint,
        DB_PORT: databasePort,
        DB_NAME: "project_platform",
      },
      secrets: {
        DB_USERNAME: ecs.Secret.fromSecretsManager(databaseSecret, "username"),
        DB_PASSWORD: ecs.Secret.fromSecretsManager(databaseSecret, "password"),
      },
      command: [
        "node",
        "-e",
        "const http = require('http'); const server = http.createServer((req, res) => { if (req.url === '/health') { res.writeHead(200, { 'Content-Type': 'text/plain' }); res.end('API Service OK'); } else { res.writeHead(404); res.end('Not Found'); } }); server.listen(3000, () => console.log('API service running on port 3000'));",
      ],
      healthCheck: {
        command: ["CMD-SHELL", "wget --no-verbose --tries=1 --spider http://localhost:3000/health || exit 1"],
        interval: Duration.seconds(30),
        timeout: Duration.seconds(5),
        retries: 3,
        startPeriod: Duration.seconds(60),
      },
    });
    // Worker
    const workerContainer = this.workerTaskDefinition.addContainer("WorkerContainer", {
      image: ecs.ContainerImage.fromRegistry("node:20.9.0-alpine"),
      containerName: `${project}-worker-container`,
      logging: ecs.LogDriver.awsLogs({
        streamPrefix: `${project}-worker`,
        logGroup: workerLogGroup,
      }),
      environment: {
        PORT: "3011",
        NODE_ENV: "development",
        SERVICE_TYPE: "worker",
        DB_HOST: databaseEndpoint,
        DB_PORT: databasePort,
        DB_NAME: "project_platform",
      },
      secrets: {
        DB_USERNAME: ecs.Secret.fromSecretsManager(databaseSecret, "username"),
        DB_PASSWORD: ecs.Secret.fromSecretsManager(databaseSecret, "password"),
      },
      command: [
        "node",
        "-e",
        "const http = require('http'); const server = http.createServer((req, res) => { if (req.url === '/health') { res.writeHead(200, { 'Content-Type': 'text/plain' }); res.end('Worker Service OK'); } else { res.writeHead(404); res.end('Not Found'); } }); server.listen(3011, () => console.log('Worker service running on port 3011')); setInterval(() => { console.log('Worker heartbeat:', new Date().toISOString()); }, 30000);",
      ],
      healthCheck: {
        command: ["CMD-SHELL", "wget --no-verbose --tries=1 --spider http://localhost:3011/health || exit 1"],
        interval: Duration.seconds(30),
        timeout: Duration.seconds(5),
        retries: 3,
        startPeriod: Duration.seconds(60),
      },
    });
    // Admin
    const adminContainer = this.adminTaskDefinition.addContainer("AdminContainer", {
      image: ecs.ContainerImage.fromRegistry("node:20.9.0-alpine"),
      containerName: `${project}-admin-container`,
      logging: ecs.LogDriver.awsLogs({
        streamPrefix: `${project}-admin`,
        logGroup: adminLogGroup,
      }),
      environment: {
        PORT: "3001",
        NODE_ENV: "development",
        SERVICE_TYPE: "admin",
        DB_HOST: databaseEndpoint,
        DB_PORT: databasePort,
        DB_NAME: "project_platform",
      },
      secrets: {
        DB_USERNAME: ecs.Secret.fromSecretsManager(databaseSecret, "username"),
        DB_PASSWORD: ecs.Secret.fromSecretsManager(databaseSecret, "password"),
      },
      command: [
        "node",
        "-e",
        "const http = require('http'); const server = http.createServer((req, res) => { if (req.url === '/health') { res.writeHead(200, { 'Content-Type': 'text/plain' }); res.end('Admin Service OK'); } else { res.writeHead(404); res.end('Not Found'); } }); server.listen(3001, () => console.log('Admin service running on port 3001'));",
      ],
      healthCheck: {
        command: ["CMD-SHELL", "wget --no-verbose --tries=1 --spider http://localhost:3001/health || exit 1"],
        interval: Duration.seconds(30),
        timeout: Duration.seconds(5),
        retries: 3,
        startPeriod: Duration.seconds(60),
      },
    });
    // #########################################################

    // Container 포트 매핑
    // #########################################################
    // API
    apiContainer.addPortMappings({
      containerPort: 3000,
      protocol: ecs.Protocol.TCP,
    });
    // Worker
    workerContainer.addPortMappings({
      containerPort: 3011,
      protocol: ecs.Protocol.TCP,
    });
    // Admin
    adminContainer.addPortMappings({
      containerPort: 3001,
      protocol: ecs.Protocol.TCP,
    });
    // #########################################################

    // Services 생성
    // #########################################################
    // API
    this.apiService = new ecs.FargateService(this, "ApiService", {
      cluster: this.cluster,
      taskDefinition: this.apiTaskDefinition,
      serviceName: `${project}-api-service`,
      desiredCount: 1, // 개발환경에서는 1개 인스턴스
      assignPublicIp: false, // Private 서브넷에서 실행
      vpcSubnets: {
        subnets: privateSubnets,
      },
      securityGroups: [ecsSecurityGroup],
      minHealthyPercent: 50, // 롤링 업데이트 시 최소 50% 유지
      maxHealthyPercent: 200, // 롤링 업데이트 시 최대 200% 허용
      capacityProviderStrategies: [
        {
          capacityProvider: "FARGATE_SPOT", // 비용 절약을 위한 Spot 인스턴스
          weight: 1,
        },
      ],
      enableExecuteCommand: true, // ECS Exec 활성화 (디버깅용)
    });
    // Worker
    this.workerService = new ecs.FargateService(this, "WorkerService", {
      cluster: this.cluster,
      taskDefinition: this.workerTaskDefinition,
      serviceName: `${project}-worker-service`,
      desiredCount: 1,
      assignPublicIp: false,
      vpcSubnets: {
        subnets: privateSubnets,
      },
      securityGroups: [ecsSecurityGroup],
      minHealthyPercent: 50,
      maxHealthyPercent: 200,
      capacityProviderStrategies: [
        {
          capacityProvider: "FARGATE_SPOT",
          weight: 1,
        },
      ],
      enableExecuteCommand: true,
    });
    // Admin ECS Service 생성
    this.adminService = new ecs.FargateService(this, "AdminService", {
      cluster: this.cluster,
      taskDefinition: this.adminTaskDefinition,
      serviceName: `${project}-admin-service`,
      desiredCount: 1,
      assignPublicIp: false,
      vpcSubnets: {
        subnets: privateSubnets,
      },
      securityGroups: [ecsSecurityGroup],
      minHealthyPercent: 50,
      maxHealthyPercent: 200,
      capacityProviderStrategies: [
        {
          capacityProvider: "FARGATE_SPOT",
          weight: 1,
        },
      ],
      enableExecuteCommand: true,
    });
    // #########################################################

    // Service를 Target Group에 연결
    // #########################################################
    // API
    apiTargetGroup.addTarget(this.apiService);
    // Worker
    workerTargetGroup.addTarget(this.workerService);
    // Admin
    adminTargetGroup.addTarget(this.adminService);
    // #########################################################


    // Auto Scaling 설정
    // #########################################################
    const apiScaling = this.apiService.autoScaleTaskCount({
        minCapacity: 1,
        maxCapacity: 3, // 개발환경에서는 최대 3개
    });
    apiScaling.scaleOnCpuUtilization("ApiCpuScaling", {
        targetUtilizationPercent: 70,
        scaleInCooldown: Duration.minutes(5),
        scaleOutCooldown: Duration.minutes(2),
    });
    const workerScaling = this.workerService.autoScaleTaskCount({
        minCapacity: 1,
        maxCapacity: 3,
    });
    workerScaling.scaleOnCpuUtilization("WorkerCpuScaling", {
        targetUtilizationPercent: 70,
        scaleInCooldown: Duration.minutes(5),
        scaleOutCooldown: Duration.minutes(2),
    });
    const adminScaling = this.adminService.autoScaleTaskCount({
        minCapacity: 1,
        maxCapacity: 3,
    });
    adminScaling.scaleOnCpuUtilization("AdminCpuScaling", {
        targetUtilizationPercent: 70,
        scaleInCooldown: Duration.minutes(5),
        scaleOutCooldown: Duration.minutes(2),
    });
    // #########################################################

    // Outputs
    // #########################################################
    new CfnOutput(this, "ClusterName", {
      value: this.cluster.clusterName,
      description: "ECS Cluster Name",
      exportName: "ProjectClusterName",
    });
    new CfnOutput(this, "ClusterArn", {
      value: this.cluster.clusterArn,
      description: "ECS Cluster ARN",
      exportName: "ProjectClusterArn",
    });
    new CfnOutput(this, "ApiServiceName", {
      value: this.apiService.serviceName,
      description: "API ECS Service Name",
      exportName: "ProjectApiServiceName",
    });
    new CfnOutput(this, "ApiServiceArn", {
      value: this.apiService.serviceArn,
      description: "API ECS Service ARN",
      exportName: "ProjectApiServiceArn",
    });
    new CfnOutput(this, "WorkerServiceName", {
      value: this.workerService.serviceName,
      description: "Worker ECS Service Name",
      exportName: "ProjectWorkerServiceName",
    });
    new CfnOutput(this, "WorkerServiceArn", {
      value: this.workerService.serviceArn,
      description: "Worker ECS Service ARN",
      exportName: "ProjectWorkerServiceArn",
    });
    new CfnOutput(this, "AdminServiceName", {
      value: this.adminService.serviceName,
      description: "Admin ECS Service Name",
      exportName: "ProjectAdminServiceName",
    });
    new CfnOutput(this, "AdminServiceArn", {
      value: this.adminService.serviceArn,
      description: "Admin ECS Service ARN",
      exportName: "ProjectAdminServiceArn",
    });
    // #########################################################
  }
}
