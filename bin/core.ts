import "source-map-support/register";
import { config } from "dotenv";
import * as cdk from "aws-cdk-lib";

import { VpcStack } from "../lib/common/vpc-stack";
import { SecurityGroupStack } from "../lib/common/security-group-stack";
import { BaseIamStack } from "../lib/common/base-iam-stack";
import { validateEnvironment } from "../lib/types/environment";
import { BastionStack } from "../lib/common/bastion-stack";

config();

const app = new cdk.App();

// 환경변수 검증 및 로드
const envConfig = validateEnvironment();

// 환경변수에서 AWS 설정 가져오기
const account = envConfig.account;
const region = envConfig.region;

if (!account) {
  throw new Error(
    "AWS account not found. Please set AWS_ACCOUNT_ID in .envrc.private or configure AWS CLI:\n" +
    "  echo 'export AWS_ACCOUNT_ID=123456789012' >> .envrc.private\n" +
    "  echo 'export AWS_DEFAULT_REGION=ap-northeast-2' >> .envrc.private\n" +
    "  direnv allow"
  );
}

// CDK 환경 설정
const env = { account, region };

console.log(`🚀 Deploying core infrastructure to account ${account} in region ${region}`);

// ==========================================
// 코어 인프라 (VPC, Security Groups, Base IAM)
// ==========================================

// VPC 스택 - 모든 네트워크 리소스의 기반
const vpcStack = new VpcStack(app, "CoreVpcStack", { env });

// 보안 그룹 스택 - 네트워크 접근 규칙
const securityGroupStack = new SecurityGroupStack(app, "CoreSecurityGroupStack", {
  env,
  vpc: vpcStack.vpc,
  bastionTestIps: envConfig.bastionTestIps,
});
securityGroupStack.addDependency(vpcStack);

// 기본 IAM 스택 - 기본 IAM 역할들 (구체적인 정책은 각 스택에서 추가)
const baseIamStack = new BaseIamStack(app, "CoreBaseIamStack", { env });

// Bastion 스택
const bastionStack = new BastionStack(app, "CoreBastionStack", {
  env,
  vpc: vpcStack.vpc,
  bastionSecurityGroup: securityGroupStack.bastionSecurityGroup,
  publicSubnets: vpcStack.publicSubnets,
});
bastionStack.addDependency(securityGroupStack);

// 코어 인프라 식별을 위한 태그 추가
cdk.Tags.of(app).add("Infrastructure", "Core");
cdk.Tags.of(app).add("ManagedBy", "CDK");

app.synth();