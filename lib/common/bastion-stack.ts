import { Stack, StackProps, CfnOutput } from "aws-cdk-lib";
import { aws_ec2 as ec2 } from "aws-cdk-lib";
import { Construct } from "constructs";

interface BastionStackProps extends StackProps {
  vpc: ec2.IVpc;
  bastionSecurityGroup: ec2.SecurityGroup;
  publicSubnets: ec2.ISubnet[];
}

export class BastionStack extends Stack {
  public readonly bastionHost: ec2.Instance;

  constructor(scope: Construct, id: string, props: BastionStackProps) {
    super(scope, id, props);

    const { vpc, bastionSecurityGroup, publicSubnets } = props;

    // 키페어 생성
    // #########################################################
    const keyPair = new ec2.KeyPair(this, "BastionKeyPair", {
      keyPairName: "my-bastion-key",
      type: ec2.KeyPairType.RSA,
      format: ec2.KeyPairFormat.PEM,
    });
    // #########################################################

    // 고정된 Amazon Linux 2023 AMI 사용 (버전 변경 시 인스턴스 재생성 방지)
    // Amazon Linux 2023 AMI 2023.8.20250808.1 x86_64 HVM kernel-6.1
    // #########################################################
    const amazonLinux2023 = ec2.MachineImage.genericLinux({
      "ap-northeast-2": "ami-0897f20d7e803af8f",
    });
    // #########################################################

    // Bastion 호스트 생성
    // #########################################################
    this.bastionHost = new ec2.Instance(this, "BastionHost", {
      vpc: vpc,
      vpcSubnets: {
        subnets: [publicSubnets[0]], // 첫 번째 public 서브넷에 배치
      },
      instanceType: ec2.InstanceType.of(
        ec2.InstanceClass.T3,
        ec2.InstanceSize.MICRO,
      ),
      machineImage: amazonLinux2023,
      securityGroup: bastionSecurityGroup,
      keyPair: keyPair,
      instanceName: "my-bastion",
      // Public IP 자동 할당을 위해 명시적으로 설정하지 않음 (서브넷 설정에 따름)
    });
    // #########################################################

    // Outputs
    // #########################################################
    new CfnOutput(this, "BastionInstanceId", {
      value: this.bastionHost.instanceId,
      description: "Bastion Host Instance ID",
      exportName: "MyBastionInstanceId",
    });
    new CfnOutput(this, "BastionPublicIp", {
      value: this.bastionHost.instancePublicIp,
      description: "Bastion Host Public IP",
      exportName: "MyBastionPublicIp",
    });
    new CfnOutput(this, "BastionPrivateIp", {
      value: this.bastionHost.instancePrivateIp,
      description: "Bastion Host Private IP",
      exportName: "MyBastionPrivateIp",
    });
    new CfnOutput(this, "KeyPairName", {
      value: keyPair.keyPairName,
      description: "Key Pair Name for SSH access",
      exportName: "MyBastionKeyPairName",
    });
    // Private Key 다운로드 명령
    new CfnOutput(this, "PrivateKeyDownloadCommand", {
      value: `aws ssm get-parameter --name /ec2/keypair/${keyPair.keyPairId} --with-decryption --query 'Parameter.Value' --output text > ~/.ssh/${keyPair.keyPairName}.pem && chmod 400 ~/.ssh/${keyPair.keyPairName}.pem`,
      description: "Command to download private key from SSM Parameter Store",
    });
    // SSH 연결 명령 출력 (키페어 사용)
    new CfnOutput(this, "SSHCommand", {
      value: `ssh -i ~/.ssh/${keyPair.keyPairName}.pem ec2-user@${this.bastionHost.instancePublicIp}`,
      description: "Command to connect via SSH (after downloading private key)",
    });
    // #########################################################
  }
}
