import "source-map-support/register";
import { config } from "dotenv";
import * as cdk from "aws-cdk-lib";

import { validateEnvironment } from "../lib/types/environment";
import { CoreImports } from "../lib/common/core-imports";

// 프로젝트 인프라
import { ProjectRdsStack } from "../lib/data/rds-stack";
import { ProjectElastiCacheStack } from "../lib/data/elasticache-stack";
import { ProjectAlbStack } from "../lib/network/project-alb-stack";
import { ProjectEcrStack } from "../lib/compute/ecr-stack";
import { ProjectCloudWatchLogGroupStack } from "../lib/monitor/cloudwatch-log-group-stack";
import { ProjectEcsStack } from "../lib/compute/ecs-stack";

config();

const app = new cdk.App();

// 환경변수 검증 및 로드
const envConfig = validateEnvironment();

// CDK 환경 설정
const env = {
  account: envConfig.account,
  region: envConfig.region,
};

// ==========================================
// Core Infrastructure Imports
// ==========================================

// Core 인프라 import 헬퍼 생성 - 모든 스택에서 공유
// CloudFormation Export 참조를 한 곳에서 관리
const coreImports = new CoreImports();

// ==========================================
// Project 프로젝트 인프라
// ==========================================

const projectName = "project";

// RDS 스택
const rdsStack = new ProjectRdsStack(app, "ProjectRdsStack", {
  env,
  project: projectName,
  coreImports: coreImports,
});

// ElastiCache 스택
const elastiCacheStack = new ProjectElastiCacheStack(app, "ProjectElastiCacheStack", {
  env,
  project: projectName,
  coreImports: coreImports,
});

// ALB 스택
const albStack = new ProjectAlbStack(app, "ProjectAlbStack", {
  env,
  project: projectName,
  coreImports: coreImports,
  certificateArn: envConfig.certificateArn,
  domainName: envConfig.domainName,
  subDomainApi: envConfig.subDomainApi,
  subDomainWorker: envConfig.subDomainWorker,
  subDomainAdmin: envConfig.subDomainAdmin,
});

// ECR 스택
const ecrStack = new ProjectEcrStack(app, "ProjectEcrStack", {
  env,
  project: projectName,
});

// CloudWatch 로그 그룹 스택
const logGroupStack = new ProjectCloudWatchLogGroupStack(app, "ProjectCloudWatchLogGroupStack", {
  env,
  project: projectName,
});

// ECS 스택
const ecsStack = new ProjectEcsStack(app, "ProjectEcsStack", {
  env,
  project: projectName,
  coreImports: coreImports,
  apiLogGroup: logGroupStack.apiLogGroup,
  workerLogGroup: logGroupStack.workerLogGroup,
  adminLogGroup: logGroupStack.adminLogGroup,
  databaseSecret: rdsStack.databaseSecret,
  apiTargetGroup: albStack.apiTargetGroup,
  workerTargetGroup: albStack.workerTargetGroup,
  adminTargetGroup: albStack.adminTargetGroup,
});
ecsStack.addDependency(ecrStack);
ecsStack.addDependency(logGroupStack);
ecsStack.addDependency(rdsStack);
ecsStack.addDependency(albStack);

app.synth();
