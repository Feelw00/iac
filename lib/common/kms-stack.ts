import { Stack, CfnOutput, RemovalPolicy, StackProps } from "aws-cdk-lib";
import { aws_kms as kms, aws_iam as iam } from "aws-cdk-lib";
import { Construct } from "constructs";

export class KmsStack extends Stack {
  public readonly kmsKey: kms.Key;

  constructor(scope: Construct, id: string, props: StackProps) {
    super(scope, id, props);

    // KMS 키 생성
    // #########################################################
    this.kmsKey = new kms.Key(this, "MyKmsKey", {
      description: "KMS key for My infrastructure encryption (RDS, Secrets Manager, etc.)",
      alias: "alias/my",
      enableKeyRotation: false,
      removalPolicy: RemovalPolicy.RETAIN,
    });
    // #########################################################

    // 기본 IAM 정책
    // #########################################################
    this.kmsKey.addToResourcePolicy(
      new iam.PolicyStatement({
        sid: "Enable IAM User Permissions",
        principals: [new iam.AccountRootPrincipal()],
        actions: ["kms:*"],
        resources: ["*"],
      }),
    );
    // #########################################################

    // Key Administrators
    // #########################################################
    this.kmsKey.addToResourcePolicy(
      new iam.PolicyStatement({
        sid: "Allow access for Key Administrators",
        principals: [
          new iam.ArnPrincipal(`arn:aws:iam::${this.account}:user/aws-cli`),
        ],
        actions: [
          "kms:Create*",
          "kms:Describe*",
          "kms:Enable*",
          "kms:List*",
          "kms:Put*",
          "kms:Update*",
          "kms:Revoke*",
          "kms:Disable*",
          "kms:Get*",
          "kms:Delete*",
          "kms:TagResource",
          "kms:UntagResource",
          "kms:ScheduleKeyDeletion",
          "kms:CancelKeyDeletion",
        ],
        resources: ["*"],
      }),
    );
    // #########################################################

    // Outputs
    // #########################################################
    new CfnOutput(this, "KmsKeyId", {
      value: this.kmsKey.keyId,
      description: "KMS Key ID",
      exportName: "MyKmsKeyId",
    });
    new CfnOutput(this, "KmsKeyArn", {
      value: this.kmsKey.keyArn,
      description: "KMS Key ARN",
      exportName: "MyKmsKeyArn",
    });
    new CfnOutput(this, "KmsKeyAlias", {
      value: "alias/my",
      description: "KMS Key Alias",
      exportName: "MyKmsKeyAlias",
    });
    // SOPS Configuration Instructions
    new CfnOutput(this, "SOPSConfiguration", {
      value: [
        "\n📝 SOPS Configuration Instructions:",
        "────────────────────────────────────",
        "1. Copy the following content to sops/.sops.yaml:",
        "",
        "creation_rules:",
        `  - kms: ${this.kmsKey.keyArn}`,
        "",
        "2. Or run this command:",
        `echo "creation_rules:\\n  - kms: ${this.kmsKey.keyArn}" > sops/.sops.yaml`,
        "",
        "3. Then encrypt your secrets:",
        "   cd sops && ./encrypt.sh",
        "────────────────────────────────────"
      ].join("\n"),
      description: "SOPS configuration instructions with KMS ARN"
    });
    // #########################################################
  }
}
