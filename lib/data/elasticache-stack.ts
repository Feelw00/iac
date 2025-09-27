import { Stack, StackProps, CfnOutput } from "aws-cdk-lib";
import { aws_ec2 as ec2, aws_elasticache as elasticache } from "aws-cdk-lib";
import { Construct } from "constructs";
import { CoreImports } from "../common/core-imports";

interface ProjectElastiCacheStackProps extends StackProps {
  project: string;
  coreImports: CoreImports;
}

export class ProjectElastiCacheStack extends Stack {
  public readonly replicationGroup: elasticache.CfnReplicationGroup;

  constructor(scope: Construct, id: string, props: ProjectElastiCacheStackProps) {
    super(scope, id, props);

    const { project, coreImports } = props;

    // Import Core Infrastructure
    // #########################################################
    const cacheSubnetGroupName = coreImports.cacheSubnetGroupName;
    const redisSecurityGroup = coreImports.getRedisSecurityGroup(this);
    // #########################################################
    
    // ElastiCache Parameter Group 생성 (Valkey 8.x)
    // #########################################################
    const parameterGroup = new elasticache.CfnParameterGroup(this, "ProjectValkeyParameterGroup", {
      cacheParameterGroupFamily: "valkey8",
      description: `Valkey parameter group for ${project}`,
      properties: {
        "maxmemory-policy": "allkeys-lru",
      },
    });
    // #########################################################
    
    // ElastiCache Valkey Replication Group 생성
    // #########################################################
    this.replicationGroup = new elasticache.CfnReplicationGroup(this, "ProjectValkeyReplicationGroup", {
      replicationGroupId: `${project}-valkey`,
      replicationGroupDescription: `Valkey replication group for ${project}`,
      engine: "valkey",
      engineVersion: "8.0",
      cacheNodeType: "cache.t4g.micro",
      numCacheClusters: 1,
      cacheSubnetGroupName: cacheSubnetGroupName,
      cacheParameterGroupName: parameterGroup.ref,
      securityGroupIds: [redisSecurityGroup.securityGroupId],
      automaticFailoverEnabled: false, // 자동 장애 조치
      transitEncryptionEnabled: true, // 전송 중 암호화
      transitEncryptionMode: "preferred", // 전송 중 암호화 모드(preferred: 기본값 - 암호화, 비암호화 모두 허용, required: 필수 - 암호화만 허용)
      tags: [
        {
          key: "Name",
          value: `${project}-valkey`,
        },
        {
          key: "Environment",
          value: "dev",
        },
      ],
    });
    // #########################################################
    
    // Dependencies
    // #########################################################
    this.replicationGroup.addDependency(parameterGroup);
    // #########################################################
    
    // Outputs
    // #########################################################
    new CfnOutput(this, "ValkeyEndpoint", {
      value: this.replicationGroup.attrPrimaryEndPointAddress,
      description: "Valkey Primary Endpoint Address",
      exportName: "ProjectValkeyEndpoint",
    });
    new CfnOutput(this, "ValkeyPort", {
      value: this.replicationGroup.attrPrimaryEndPointPort,
      description: "Valkey Primary Endpoint Port",
      exportName: "ProjectValkeyPort",
    });
    new CfnOutput(this, "ValkeyReplicationGroupId", {
      value: this.replicationGroup.ref,
      description: "Valkey Replication Group ID",
      exportName: "ProjectValkeyReplicationGroupId",
    });
    // #########################################################
  }
}