import { Stack, CfnOutput, Tags, StackProps } from "aws-cdk-lib";
import { aws_ec2 as ec2, aws_rds as rds, aws_elasticache as elasticache } from "aws-cdk-lib";
import { Construct } from "constructs";

export class VpcStack extends Stack {
  public readonly vpc: ec2.Vpc;
  public readonly publicSubnets: ec2.ISubnet[];
  public readonly privateSubnets: ec2.ISubnet[];
  public readonly databaseSubnets: ec2.ISubnet[];
  public readonly databaseSubnetGroup: rds.SubnetGroup;
  public readonly cacheSubnetGroup: elasticache.CfnSubnetGroup;

  constructor(scope: Construct, id: string, props: StackProps) {
    super(scope, id, props);

    // VPC 생성
    // #########################################################
    this.vpc = new ec2.Vpc(this, "MyVpc", {
      ipAddresses: ec2.IpAddresses.cidr("10.0.0.0/16"),
      maxAzs: 2, // 2개의 AZ 사용
      subnetConfiguration: [], // 빈 배열로 자동 서브넷 생성 완전 방지
      createInternetGateway: false, // 수동으로 생성
      enableDnsHostnames: true, // DNS 호스트 이름 활성화
      enableDnsSupport: true, // DNS 지원 활성화
    });
    // #########################################################

    // Internet Gateway
    // #########################################################
    const igw = new ec2.CfnInternetGateway(this, "IGW", {
      tags: [{ key: "Name", value: "my-igw" }],
    });
    new ec2.CfnVPCGatewayAttachment(this, "IGWAttachment", {
      vpcId: this.vpc.vpcId,
      internetGatewayId: igw.ref,
    });
    // #########################################################

    // Public
    // #########################################################
    const publicSubnet1 = new ec2.CfnSubnet(this, "PublicSubnet1", {
      vpcId: this.vpc.vpcId,
      cidrBlock: "10.0.0.0/20",
      availabilityZone: "ap-northeast-2a",
      mapPublicIpOnLaunch: true, // Public IP 자동 할당
      tags: [{ key: "Name", value: "my-public" }],
    });
    const publicSubnet2 = new ec2.CfnSubnet(this, "PublicSubnet2", {
      vpcId: this.vpc.vpcId,
      cidrBlock: "10.0.16.0/20",
      availabilityZone: "ap-northeast-2c",
      mapPublicIpOnLaunch: true, // Public IP 자동 할당
      tags: [{ key: "Name", value: "my-public" }],
    });
    // #########################################################

    // Private
    // #########################################################
    const privateSubnet1 = new ec2.CfnSubnet(this, "PrivateSubnet1", {
      vpcId: this.vpc.vpcId,
      cidrBlock: "10.0.64.0/20",
      availabilityZone: "ap-northeast-2a",
      tags: [{ key: "Name", value: "my-private" }],
    });
    const privateSubnet2 = new ec2.CfnSubnet(this, "PrivateSubnet2", {
      vpcId: this.vpc.vpcId,
      cidrBlock: "10.0.80.0/20",
      availabilityZone: "ap-northeast-2c",
      tags: [{ key: "Name", value: "my-private" }],
    });
    // #########################################################

    // Database
    // #########################################################
    const databaseSubnet1 = new ec2.CfnSubnet(this, "DatabaseSubnet1", {
      vpcId: this.vpc.vpcId,
      cidrBlock: "10.0.128.0/24",
      availabilityZone: "ap-northeast-2a",
      tags: [{ key: "Name", value: "my-database" }],
    });
    const databaseSubnet2 = new ec2.CfnSubnet(this, "DatabaseSubnet2", {
      vpcId: this.vpc.vpcId,
      cidrBlock: "10.0.129.0/24",
      availabilityZone: "ap-northeast-2c",
      tags: [{ key: "Name", value: "my-database" }],
    });
    // #########################################################

    // ISubnet 인터페이스를 위한 래퍼 생성
    // #########################################################
    this.publicSubnets = [
      ec2.Subnet.fromSubnetAttributes(this, "PublicSubnetRef1", {
        subnetId: publicSubnet1.ref,
        availabilityZone: "ap-northeast-2a",
      }),
      ec2.Subnet.fromSubnetAttributes(this, "PublicSubnetRef2", {
        subnetId: publicSubnet2.ref,
        availabilityZone: "ap-northeast-2c",
      }),
    ];
    this.privateSubnets = [
      ec2.Subnet.fromSubnetAttributes(this, "PrivateSubnetRef1", {
        subnetId: privateSubnet1.ref,
        availabilityZone: "ap-northeast-2a",
      }),
      ec2.Subnet.fromSubnetAttributes(this, "PrivateSubnetRef2", {
        subnetId: privateSubnet2.ref,
        availabilityZone: "ap-northeast-2c",
      }),
    ];
    this.databaseSubnets = [
      ec2.Subnet.fromSubnetAttributes(this, "DatabaseSubnetRef1", {
        subnetId: databaseSubnet1.ref,
        availabilityZone: "ap-northeast-2a",
      }),
      ec2.Subnet.fromSubnetAttributes(this, "DatabaseSubnetRef2", {
        subnetId: databaseSubnet2.ref,
        availabilityZone: "ap-northeast-2c",
      }),
    ];
    // #########################################################

    // 라우팅 테이블 생성
    // #########################################################
    // Public
    const publicRouteTable = new ec2.CfnRouteTable(this, "PublicRouteTable", {
      vpcId: this.vpc.vpcId,
      tags: [{ key: "Name", value: "my-public-rt" }],
    });

    // Private
    const privateRouteTable = new ec2.CfnRouteTable(this, "PrivateRouteTable", {
      vpcId: this.vpc.vpcId,
      tags: [{ key: "Name", value: "my-private-rt" }],
    });

    // Database
    const databaseRouteTable = new ec2.CfnRouteTable(this, "DatabaseRouteTable", {
      vpcId: this.vpc.vpcId,
      tags: [{ key: "Name", value: "my-database-rt" }],
    });
    // #########################################################

    // NAT Gateway
    // #########################################################
    // EIP
    const natEip = new ec2.CfnEIP(this, "NatGatewayEIP", {
      domain: "vpc",
      tags: [{ key: "Name", value: "my-nat-eip" }],
    });
    // NAT Gateway
    const natGateway = new ec2.CfnNatGateway(this, "MyNatGateway", {
      subnetId: publicSubnet1.ref,
      allocationId: natEip.attrAllocationId,
      tags: [{ key: "Name", value: "my-nat" }],
    });
    // #########################################################

    // 서브넷들을 라우팅 테이블에 연결
    // 라우팅 테이블에 기본 경로 추가
    // #########################################################
    // Public
    new ec2.CfnSubnetRouteTableAssociation(this, "PublicSubnetRouteTableAssociation1", {
      subnetId: publicSubnet1.ref,
      routeTableId: publicRouteTable.ref,
    });
    new ec2.CfnSubnetRouteTableAssociation(this, "PublicSubnetRouteTableAssociation2", {
      subnetId: publicSubnet2.ref,
      routeTableId: publicRouteTable.ref,
    });
    // Private
    new ec2.CfnSubnetRouteTableAssociation(this, "PrivateSubnetRouteTableAssociation1", {
      subnetId: privateSubnet1.ref,
      routeTableId: privateRouteTable.ref,
    });
    new ec2.CfnSubnetRouteTableAssociation(this, "PrivateSubnetRouteTableAssociation2", {
      subnetId: privateSubnet2.ref,
      routeTableId: privateRouteTable.ref,
    });
    // Database
    new ec2.CfnSubnetRouteTableAssociation(this, "DatabaseSubnetRouteTableAssociation1", {
      subnetId: databaseSubnet1.ref,
      routeTableId: databaseRouteTable.ref,
    });
    new ec2.CfnSubnetRouteTableAssociation(this, "DatabaseSubnetRouteTableAssociation2", {
      subnetId: databaseSubnet2.ref,
      routeTableId: databaseRouteTable.ref,
    });
    // #########################################################

    // 라우팅 테이블에 기본 경로 추가
    // #########################################################
    // Public
    new ec2.CfnRoute(this, "PublicRoute", {
      routeTableId: publicRouteTable.ref,
      destinationCidrBlock: "0.0.0.0/0",
      gatewayId: igw.ref,
    });
    // Private
    new ec2.CfnRoute(this, "PrivateRoute", {
      routeTableId: privateRouteTable.ref,
      destinationCidrBlock: "0.0.0.0/0",
      natGatewayId: natGateway.ref,
    });
    // Database
    new ec2.CfnRoute(this, "DatabaseRoute", {
      routeTableId: databaseRouteTable.ref,
      destinationCidrBlock: "0.0.0.0/0",
      natGatewayId: natGateway.ref,
    });
    // #########################################################

    // 태그 추가
    // #########################################################
    // VPC
    Tags.of(this.vpc).add("Name", "my-vpc");
    Tags.of(this.vpc).add("Environment", "dev");
    Tags.of(this.vpc).add("CDK", "true");
    // Public
    this.publicSubnets.forEach((subnet) => {
      Tags.of(subnet).add("Name", `my-public`);
      Tags.of(subnet).add("SubnetType", "Public");
      Tags.of(subnet).add("Environment", "dev");
      Tags.of(subnet).add("CDK", "true");
    });
    // Private
    this.privateSubnets.forEach((subnet) => {
      Tags.of(subnet).add("Name", `my-private`);
      Tags.of(subnet).add("SubnetType", "Private");
      Tags.of(subnet).add("Environment", "dev");
      Tags.of(subnet).add("CDK", "true");
    });
    // Database
    this.databaseSubnets.forEach((subnet) => {
      Tags.of(subnet).add("Name", `my-database`);
      Tags.of(subnet).add("SubnetType", "Database");
      Tags.of(subnet).add("Environment", "dev");
      Tags.of(subnet).add("CDK", "true");
    });
    // #########################################################

    // DB 서브넷 그룹 생성
    // #########################################################
    this.databaseSubnetGroup = new rds.SubnetGroup(this, "DatabaseSubnetGroup", {
      description: "Database subnet group for My environment",
      vpc: this.vpc,
      vpcSubnets: {
        subnets: this.databaseSubnets,
      },
      subnetGroupName: "my-db-subnet-group",
    });
    // #########################################################

    // ElastiCache
    // #########################################################
    this.cacheSubnetGroup = new elasticache.CfnSubnetGroup(this, "CacheSubnetGroup", {
      description: "ElastiCache subnet group for My environment",
      subnetIds: this.databaseSubnets.map((subnet) => subnet.subnetId),
      cacheSubnetGroupName: "my-cache-subnet-group",
    });
    // #########################################################

    // Outputs
    // #########################################################
    new CfnOutput(this, "VpcId", {
      value: this.vpc.vpcId,
      description: "VPC ID",
      exportName: "MyVpcId",
    });
    new CfnOutput(this, "VpcCidr", {
      value: this.vpc.vpcCidrBlock,
      description: "VPC CIDR Block",
      exportName: "MyVpcCidr",
    });
    new CfnOutput(this, "PublicSubnetIds", {
      value: this.publicSubnets.map((subnet) => subnet.subnetId).join(","),
      description: "Public Subnet IDs",
      exportName: "MyPublicSubnetIds",
    });
    new CfnOutput(this, "PublicSubnetId1", {
      value: this.publicSubnets[0].subnetId,
      description: "Public Subnet ID 1",
      exportName: "MyPublicSubnetId1",
    });
    new CfnOutput(this, "PublicSubnetId2", {
      value: this.publicSubnets[1].subnetId,
      description: "Public Subnet ID 2",
      exportName: "MyPublicSubnetId2",
    });
    new CfnOutput(this, "PrivateSubnetIds", {
      value: this.privateSubnets.map((subnet) => subnet.subnetId).join(","),
      description: "Private Subnet IDs",
      exportName: "MyPrivateSubnetIds",
    });
    new CfnOutput(this, "DatabaseSubnetIds", {
      value: this.databaseSubnets.map((subnet) => subnet.subnetId).join(","),
      description: "Database Subnet IDs",
      exportName: "MyDatabaseSubnetIds",
    });
    new CfnOutput(this, "DatabaseSubnetGroupName", {
      value: this.databaseSubnetGroup.subnetGroupName,
      description: "Database Subnet Group Name",
      exportName: "MyDatabaseSubnetGroupName",
    });
    new CfnOutput(this, "CacheSubnetGroupName", {
      value: this.cacheSubnetGroup.ref,
      description: "Cache Subnet Group Name",
      exportName: "MyCacheSubnetGroupName",
    });
    // #########################################################
  }
}
