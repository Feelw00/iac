import { Stack, StackProps, CfnOutput } from "aws-cdk-lib";
import { aws_iam as iam } from "aws-cdk-lib";
import { Construct } from "constructs";

export class BaseIamStack extends Stack {
  public readonly ecsTaskExecutionRole: iam.Role;
  public readonly ecsTaskRole: iam.Role;
  public readonly lambdaExecutionRole: iam.Role;
  public readonly ec2InstanceProfile: iam.InstanceProfile;

  constructor(scope: Construct, id: string, props?: StackProps) {
    super(scope, id, props);

    // ECS Task Execution Role (Fargate에서 컨테이너 실행용)
    // #########################################################
    this.ecsTaskExecutionRole = new iam.Role(this, "EcsTaskExecutionRole", {
      roleName: "base-ecs-task-execution-role",
      assumedBy: new iam.ServicePrincipal("ecs-tasks.amazonaws.com"),
      description: "Base ECS Task Execution Role for Fargate services",
      managedPolicies: [
        iam.ManagedPolicy.fromAwsManagedPolicyName("service-role/AmazonECSTaskExecutionRolePolicy"),
      ],
    });
    // #########################################################

    // ECS Task Role (컨테이너 애플리케이션이 AWS 서비스에 액세스용)
    // #########################################################
    this.ecsTaskRole = new iam.Role(this, "EcsTaskRole", {
      roleName: "base-ecs-task-role",
      assumedBy: new iam.ServicePrincipal("ecs-tasks.amazonaws.com"),
      description: "Base ECS Task Role for application containers",
    });
    // #########################################################

    // Lambda Execution Role
    // #########################################################
    this.lambdaExecutionRole = new iam.Role(this, "LambdaExecutionRole", {
      roleName: "base-lambda-execution-role",
      assumedBy: new iam.ServicePrincipal("lambda.amazonaws.com"),
      description: "Base Lambda Execution Role",
      managedPolicies: [
        iam.ManagedPolicy.fromAwsManagedPolicyName("service-role/AWSLambdaBasicExecutionRole"),
      ],
    });
    // #########################################################

    // EC2 Instance Role and Profile
    // #########################################################
    const ec2Role = new iam.Role(this, "Ec2InstanceRole", {
      roleName: "base-ec2-instance-role",
      assumedBy: new iam.ServicePrincipal("ec2.amazonaws.com"),
      description: "Base EC2 Instance Role",
    });

    this.ec2InstanceProfile = new iam.InstanceProfile(this, "Ec2InstanceProfile", {
      instanceProfileName: "base-ec2-instance-profile",
      role: ec2Role,
    });
    // #########################################################

    // Outputs for other stacks to reference
    // #########################################################
    new CfnOutput(this, "EcsTaskExecutionRoleArn", {
      value: this.ecsTaskExecutionRole.roleArn,
      description: "Base ECS Task Execution Role ARN",
      exportName: "BaseEcsTaskExecutionRoleArn",
    });

    new CfnOutput(this, "EcsTaskRoleArn", {
      value: this.ecsTaskRole.roleArn,
      description: "Base ECS Task Role ARN",
      exportName: "BaseEcsTaskRoleArn",
    });

    new CfnOutput(this, "LambdaExecutionRoleArn", {
      value: this.lambdaExecutionRole.roleArn,
      description: "Base Lambda Execution Role ARN",
      exportName: "BaseLambdaExecutionRoleArn",
    });

    new CfnOutput(this, "Ec2InstanceProfileArn", {
      value: this.ec2InstanceProfile.instanceProfileArn,
      description: "Base EC2 Instance Profile ARN", 
      exportName: "BaseEc2InstanceProfileArn",
    });
    // #########################################################
  }
}