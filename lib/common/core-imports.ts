import { Fn } from "aws-cdk-lib";
import { aws_ec2 as ec2, aws_rds as rds } from "aws-cdk-lib";
import { Construct } from "constructs";

/**
 * Core infrastructure imports from CloudFormation exports
 * 이 클래스는 Core 스택에서 export한 리소스들을 import하는 중앙 집중식 헬퍼입니다.
 */
export class CoreImports {
  // VPC 관련
  readonly vpcId: string;
  readonly publicSubnetId1: string;
  readonly publicSubnetId2: string;
  readonly privateSubnetIds: string;
  readonly databaseSubnetGroupName: string;
  readonly cacheSubnetGroupName: string;

  // Security Group 관련
  readonly rdsSecurityGroupId: string;
  readonly redisSecurityGroupId: string;
  readonly ecsSecurityGroupId: string;
  readonly albSecurityGroupId: string;
  readonly bastionSecurityGroupId: string;

  constructor() {
    // VPC 관련 Exports
    this.vpcId = Fn.importValue("MyVpcId");
    this.publicSubnetId1 = Fn.importValue("MyPublicSubnetId1");
    this.publicSubnetId2 = Fn.importValue("MyPublicSubnetId2");
    this.privateSubnetIds = Fn.importValue("MyPrivateSubnetIds");
    this.databaseSubnetGroupName = Fn.importValue("MyDatabaseSubnetGroupName");
    this.cacheSubnetGroupName = Fn.importValue("MyCacheSubnetGroupName");

    // Security Group Exports
    this.rdsSecurityGroupId = Fn.importValue("MyRdsSecurityGroupId");
    this.redisSecurityGroupId = Fn.importValue("MyRedisSecurityGroupId");
    this.ecsSecurityGroupId = Fn.importValue("MyEcsSecurityGroupId");
    this.albSecurityGroupId = Fn.importValue("MyAlbSecurityGroupId");
    this.bastionSecurityGroupId = Fn.importValue("MyBastionSecurityGroupId");
  }

  /**
   * VPC를 가져옵니다
   */
  getVpc(scope: Construct, id: string = "ImportedVpc"): ec2.IVpc {
    return ec2.Vpc.fromVpcAttributes(scope, id, {
      vpcId: this.vpcId,
      availabilityZones: ["ap-northeast-2a", "ap-northeast-2c"],
    });
  }

  /**
   * VPC with public subnets를 가져옵니다 (ALB용)
   */
  getVpcWithPublicSubnets(scope: Construct, id: string = "ImportedVpcWithSubnets"): ec2.IVpc {
    return ec2.Vpc.fromVpcAttributes(scope, id, {
      vpcId: this.vpcId,
      availabilityZones: ["ap-northeast-2a", "ap-northeast-2c"],
      publicSubnetIds: [this.publicSubnetId1, this.publicSubnetId2],
    });
  }

  /**
   * Public Subnets를 가져옵니다
   */
  getPublicSubnets(scope: Construct): ec2.ISubnet[] {
    return [
      ec2.Subnet.fromSubnetId(scope, "ImportedPublicSubnet1", this.publicSubnetId1),
      ec2.Subnet.fromSubnetId(scope, "ImportedPublicSubnet2", this.publicSubnetId2),
    ];
  }

  /**
   * Private Subnets를 가져옵니다
   */
  getPrivateSubnets(scope: Construct): ec2.ISubnet[] {
    // CloudFormation Export는 comma-separated string으로 전달됨
    // Fn.split을 사용하여 배열로 변환
    const subnetIds = Fn.split(",", this.privateSubnetIds);

    // 각 subnet ID에 대해 ISubnet 객체 생성
    return [
      ec2.Subnet.fromSubnetId(scope, "ImportedPrivateSubnet1", Fn.select(0, subnetIds)),
      ec2.Subnet.fromSubnetId(scope, "ImportedPrivateSubnet2", Fn.select(1, subnetIds)),
    ];
  }

  /**
   * Database Subnet Group을 가져옵니다
   */
  getDatabaseSubnetGroup(scope: Construct, id: string = "ImportedDbSubnetGroup"): rds.ISubnetGroup {
    return rds.SubnetGroup.fromSubnetGroupName(
      scope,
      id,
      this.databaseSubnetGroupName
    );
  }

  /**
   * RDS Security Group을 가져옵니다
   */
  getRdsSecurityGroup(scope: Construct, id: string = "ImportedRdsSecurityGroup"): ec2.ISecurityGroup {
    return ec2.SecurityGroup.fromSecurityGroupId(
      scope,
      id,
      this.rdsSecurityGroupId
    );
  }

  /**
   * Redis Security Group을 가져옵니다
   */
  getRedisSecurityGroup(scope: Construct, id: string = "ImportedRedisSecurityGroup"): ec2.ISecurityGroup {
    return ec2.SecurityGroup.fromSecurityGroupId(
      scope,
      id,
      this.redisSecurityGroupId
    );
  }

  /**
   * ECS Security Group을 가져옵니다
   */
  getEcsSecurityGroup(scope: Construct, id: string = "ImportedEcsSecurityGroup"): ec2.ISecurityGroup {
    return ec2.SecurityGroup.fromSecurityGroupId(
      scope,
      id,
      this.ecsSecurityGroupId
    );
  }

  /**
   * ALB Security Group을 가져옵니다
   */
  getAlbSecurityGroup(scope: Construct, id: string = "ImportedAlbSecurityGroup"): ec2.ISecurityGroup {
    return ec2.SecurityGroup.fromSecurityGroupId(
      scope,
      id,
      this.albSecurityGroupId
    );
  }
}