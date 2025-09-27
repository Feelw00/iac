import { Stack, StackProps, CfnOutput, Duration } from "aws-cdk-lib";
import { aws_ec2 as ec2, aws_rds as rds, aws_secretsmanager as secretsmanager } from "aws-cdk-lib";
import { Construct } from "constructs";
import { CoreImports } from "../common/core-imports";

interface ProjectRdsStackProps extends StackProps {
  project: string;
  coreImports: CoreImports;
}

export class ProjectRdsStack extends Stack {
  public readonly database: rds.DatabaseInstance;
  public readonly databaseSecret: secretsmanager.Secret;

  constructor(scope: Construct, id: string, props: ProjectRdsStackProps) {
    super(scope, id, props);

    const { project, coreImports } = props;

    // Import Core Infrastructure
    // #########################################################
    const vpc = coreImports.getVpc(this);
    const databaseSubnetGroup = coreImports.getDatabaseSubnetGroup(this);
    const rdsSecurityGroup = coreImports.getRdsSecurityGroup(this);
    // #########################################################

    // DB 자격 증명을 위한 Secrets Manager 시크릿 생성
    // #########################################################
    this.databaseSecret = new secretsmanager.Secret(this, "ProjectDbSecret", {
      description: `RDS credentials for ${project}`,
      generateSecretString: {
        secretStringTemplate: JSON.stringify({ username: "lucas" }),
        generateStringKey: "password",
        excludeCharacters: '"@/\\',
        includeSpace: false,
        passwordLength: 16,
      },
    });
    // #########################################################

    // RDS 파라미터 그룹 (MariaDB 11.4.5용)
    // #########################################################
    const parameterGroup = new rds.ParameterGroup(this, "ProjectDbParameterGroup", {
      engine: rds.DatabaseInstanceEngine.mariaDb({
        version: rds.MariaDbEngineVersion.VER_11_4_5,
      }),
      description: `Parameter group for ${project} MariaDB 11.4.5`,
      parameters: {
        character_set_server: "utf8mb4",
        collation_server: "utf8mb4_unicode_ci",
        max_connections: "100",
      },
    });
    // #########################################################
    
    // RDS 인스턴스 생성
    // #########################################################
    this.database = new rds.DatabaseInstance(this, "ProjectDatabase", {
      engine: rds.DatabaseInstanceEngine.mariaDb({
        version: rds.MariaDbEngineVersion.VER_11_4_5,
      }),
      instanceType: ec2.InstanceType.of(ec2.InstanceClass.T4G, ec2.InstanceSize.MICRO),
      credentials: rds.Credentials.fromSecret(this.databaseSecret),
      vpc: vpc,
      subnetGroup: databaseSubnetGroup,
      securityGroups: [rdsSecurityGroup],
      instanceIdentifier: `${project}`,
      databaseName: "project_platform",
      allocatedStorage: 20,
      maxAllocatedStorage: 100,
      storageType: rds.StorageType.GP3,
      storageEncrypted: true,
      multiAz: false,
      parameterGroup: parameterGroup,
      backupRetention: Duration.days(7),
      deletionProtection: false,
    });
    // #########################################################

    // Outputs
    // #########################################################
    new CfnOutput(this, "DatabaseEndpoint", {
      value: this.database.instanceEndpoint.hostname,
      description: "RDS Database Endpoint",
      exportName: "ProjectDatabaseEndpoint",
    });
    new CfnOutput(this, "DatabasePort", {
      value: this.database.instanceEndpoint.port.toString(),
      description: "RDS Database Port",
      exportName: "ProjectDatabasePort",
    });
    new CfnOutput(this, "DatabaseSecretArn", {
      value: this.databaseSecret.secretArn,
      description: "RDS Database Secret ARN",
      exportName: "ProjectDatabaseSecretArn",
    });
    new CfnOutput(this, "DatabaseName", {
      value: "project_platform",
      description: "RDS Database Name",
      exportName: "ProjectDatabaseName",
    });
    new CfnOutput(this, "DatabaseInstanceIdentifier", {
      value: "project-dev",
      description: "RDS Instance Identifier",
      exportName: "ProjectDatabaseInstanceId",
    });
    // #########################################################
  }
}
