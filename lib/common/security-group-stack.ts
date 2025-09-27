import { Stack, StackProps, CfnOutput } from "aws-cdk-lib";
import { aws_ec2 as ec2 } from "aws-cdk-lib";
import { Construct } from "constructs";

interface SecurityGroupStackProps extends StackProps {
  vpc: ec2.IVpc;
  bastionTestIps: string[];
}

export class SecurityGroupStack extends Stack {
  public readonly bastionSecurityGroup: ec2.SecurityGroup;
  public readonly albSecurityGroup: ec2.SecurityGroup;
  public readonly ecsSecurityGroup: ec2.SecurityGroup;
  public readonly rdsSecurityGroup: ec2.SecurityGroup;
  public readonly redisSecurityGroup: ec2.SecurityGroup;

  constructor(scope: Construct, id: string, props: SecurityGroupStackProps) {
    super(scope, id, props);

    const { vpc, bastionTestIps } = props;

    // Bastion Security Group (테스트 IP에서만 접근)
    // #########################################################
    this.bastionSecurityGroup = new ec2.SecurityGroup(this, "BastionSecurityGroup", {
      vpc: vpc,
      description: "Security group for Bastion host",
      allowAllOutbound: true,
    });
    bastionTestIps.forEach((ip) => {
      this.bastionSecurityGroup.addIngressRule(ec2.Peer.ipv4(ip), ec2.Port.tcp(22), `Allow SSH access from test IP`);
    });
    // #########################################################

    // ALB Security Group (인터넷에서 ALB로 80, 443 포트 접근)
    // #########################################################
    this.albSecurityGroup = new ec2.SecurityGroup(this, "AlbSecurityGroup", {
      vpc: vpc,
      description: "Security group for Application Load Balancer",
      allowAllOutbound: true,
    });
    this.albSecurityGroup.addIngressRule(ec2.Peer.anyIpv4(), ec2.Port.tcp(80), "Allow HTTP access from anywhere");
    this.albSecurityGroup.addIngressRule(ec2.Peer.anyIpv4(), ec2.Port.tcp(443), "Allow HTTPS access from anywhere");
    // #########################################################
    
    // ECS Security Group (ALB에서만 접근)
    // #########################################################
    this.ecsSecurityGroup = new ec2.SecurityGroup(this, "EcsSecurityGroup", {
      vpc: vpc,
      description: "Security group for ECS Fargate services",
      allowAllOutbound: true,
    });
    this.ecsSecurityGroup.addIngressRule(
      this.albSecurityGroup,
      ec2.Port.tcp(3000),
      "Allow ALB to access API service on port 3000",
    );
    this.ecsSecurityGroup.addIngressRule(
      this.albSecurityGroup,
      ec2.Port.tcp(3011),
      "Allow ALB to access Worker service on port 3011",
    );
    this.ecsSecurityGroup.addIngressRule(
      this.albSecurityGroup,
      ec2.Port.tcp(3001),
      "Allow ALB to access Admin service on port 3001",
    );
    // #########################################################
    
    // RDS Security Group (Bastion과 ECS에서만 접근)
    // #########################################################
    this.rdsSecurityGroup = new ec2.SecurityGroup(this, "RdsSecurityGroup", {
      vpc: vpc,
      description: "Security group for RDS MariaDB",
      allowAllOutbound: false, // RDS는 아웃바운드 불필요
    });
    this.rdsSecurityGroup.addIngressRule(
      this.bastionSecurityGroup,
      ec2.Port.tcp(3306),
      "Allow Bastion to access MariaDB on port 3306",
    );
    this.rdsSecurityGroup.addIngressRule(
      this.ecsSecurityGroup,
      ec2.Port.tcp(3306),
      "Allow ECS services to access MariaDB on port 3306",
    );
    // #########################################################

    // Redis Security Group (Bastion과 ECS에서만 접근)
    // #########################################################
    this.redisSecurityGroup = new ec2.SecurityGroup(this, "RedisSecurityGroup", {
      vpc: vpc,
      description: "Security group for ElastiCache Redis",
      allowAllOutbound: false, // Redis는 아웃바운드 불필요
    });
    this.redisSecurityGroup.addIngressRule(
      this.bastionSecurityGroup,
      ec2.Port.tcp(6379),
      "Allow Bastion to access Redis on port 6379",
    );
    this.redisSecurityGroup.addIngressRule(
      this.ecsSecurityGroup,
      ec2.Port.tcp(6379),
      "Allow ECS services to access Redis on port 6379",
    );
    // #########################################################
    
    // Outputs
    // #########################################################
    new CfnOutput(this, "BastionSecurityGroupId", {
      value: this.bastionSecurityGroup.securityGroupId,
      description: "Bastion Security Group ID",
      exportName: "MyBastionSecurityGroupId",
    });
    new CfnOutput(this, "AlbSecurityGroupId", {
      value: this.albSecurityGroup.securityGroupId,
      description: "ALB Security Group ID",
      exportName: "MyAlbSecurityGroupId",
    });
    new CfnOutput(this, "EcsSecurityGroupId", {
      value: this.ecsSecurityGroup.securityGroupId,
      description: "ECS Security Group ID",
      exportName: "MyEcsSecurityGroupId",
    });
    new CfnOutput(this, "RdsSecurityGroupId", {
      value: this.rdsSecurityGroup.securityGroupId,
      description: "RDS Security Group ID",
      exportName: "MyRdsSecurityGroupId",
    });
    new CfnOutput(this, "RedisSecurityGroupId", {
      value: this.redisSecurityGroup.securityGroupId,
      description: "Redis Security Group ID",
      exportName: "MyRedisSecurityGroupId",
    });
    // #########################################################
  }
}
