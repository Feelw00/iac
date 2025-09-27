import "source-map-support/register";
import * as cdk from "aws-cdk-lib";

import { KmsStack } from "../lib/common/kms-stack";

// 참고: KMS가 SOPS를 위해 먼저 생성되어야 하므로 Auth 스택은 dotenv를 사용하지 않음
// AWS 자격증명은 direnv (.envrc.private) 또는 AWS CLI/SDK 설정을 통해 설정해야 함

const app = new cdk.App();

// 환경변수에서 AWS 설정 가져오기 (direnv 또는 AWS CLI로 설정)
const account = process.env.AWS_ACCOUNT_ID;
const region = process.env.AWS_DEFAULT_REGION || "ap-northeast-2";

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

console.log(`🚀 Deploying auth infrastructure to account ${account} in region ${region}`);

// ==========================================
// 인증 인프라 (KMS)
// ==========================================

// KMS 스택 - 모든 서비스를 위한 암호화 키
const kmsStack = new KmsStack(app, "KmsStack", { env });

// 인증 인프라 식별을 위한 태그 추가
cdk.Tags.of(app).add("Infrastructure", "Auth");
cdk.Tags.of(app).add("ManagedBy", "CDK");

app.synth();