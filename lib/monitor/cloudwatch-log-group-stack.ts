import { Stack, StackProps, CfnOutput, RemovalPolicy, Fn } from "aws-cdk-lib";
import { aws_logs as logs, aws_iam as iam } from "aws-cdk-lib";
import { Construct } from "constructs";

interface ProjectCloudWatchLogGroupStackProps extends StackProps {
  project: string;
}

export class ProjectCloudWatchLogGroupStack extends Stack {
  public readonly apiLogGroup: logs.LogGroup;
  public readonly workerLogGroup: logs.LogGroup;
  public readonly adminLogGroup: logs.LogGroup;

  constructor(scope: Construct, id: string, props: ProjectCloudWatchLogGroupStackProps) {
    super(scope, id, props);

    const { project } = props;

    // Import Base IAM Task Execution Role to add CloudWatch Logs permissions
    // #########################################################
    const baseTaskExecutionRoleArn = Fn.importValue("BaseEcsTaskExecutionRoleArn");
    const taskExecutionRole = iam.Role.fromRoleArn(this, "ImportedTaskExecutionRole", baseTaskExecutionRoleArn);
    // #########################################################

    // Log Group 생성
    // #########################################################
    // API
    this.apiLogGroup = new logs.LogGroup(this, "ApiLogGroup", {
      logGroupName: `/ecs/${project}-api-log-group`,
      retention: logs.RetentionDays.TWO_WEEKS, // 2주간 보존
      removalPolicy: RemovalPolicy.DESTROY, // 개발환경에서는 스택 삭제 시 로그도 삭제
    });
    // Worker
    this.workerLogGroup = new logs.LogGroup(this, "WorkerLogGroup", {
      logGroupName: `/ecs/${project}-worker-log-group`,
      retention: logs.RetentionDays.TWO_WEEKS,
      removalPolicy: RemovalPolicy.DESTROY,
    });
    // Admin
    this.adminLogGroup = new logs.LogGroup(this, "AdminLogGroup", {
      logGroupName: `/ecs/${project}-admin-log-group`,
      retention: logs.RetentionDays.TWO_WEEKS,
      removalPolicy: RemovalPolicy.DESTROY,
    });
    // #########################################################

    // Grant CloudWatch Logs permissions to Task Execution Role
    // #########################################################
    taskExecutionRole.addToPrincipalPolicy(new iam.PolicyStatement({
      sid: "AllowLogging",
      effect: iam.Effect.ALLOW,
      actions: [
        "logs:PutLogEvents",
        "logs:CreateLogStream",
        "logs:CreateLogGroup",
      ],
      resources: [
        this.apiLogGroup.logGroupArn + ":*",
        this.workerLogGroup.logGroupArn + ":*", 
        this.adminLogGroup.logGroupArn + ":*",
      ],
    }));
    // #########################################################
    
    // Outputs
    // #########################################################
    new CfnOutput(this, "ApiLogGroupName", {
      value: this.apiLogGroup.logGroupName,
      description: "API CloudWatch Log Group Name",
      exportName: "ProjectApiLogGroupName",
    });
    new CfnOutput(this, "ApiLogGroupArn", {
      value: this.apiLogGroup.logGroupArn,
      description: "API CloudWatch Log Group ARN",
      exportName: "ProjectApiLogGroupArn",
    });
    new CfnOutput(this, "WorkerLogGroupName", {
      value: this.workerLogGroup.logGroupName,
      description: "Worker CloudWatch Log Group Name",
      exportName: "ProjectWorkerLogGroupName",
    });
    new CfnOutput(this, "WorkerLogGroupArn", {
      value: this.workerLogGroup.logGroupArn,
      description: "Worker CloudWatch Log Group ARN",
      exportName: "ProjectWorkerLogGroupArn",
    });
    new CfnOutput(this, "AdminLogGroupName", {
      value: this.adminLogGroup.logGroupName,
      description: "Admin CloudWatch Log Group Name",
      exportName: "ProjectAdminLogGroupName",
    });
    new CfnOutput(this, "AdminLogGroupArn", {
      value: this.adminLogGroup.logGroupArn,
      description: "Admin CloudWatch Log Group ARN",
      exportName: "ProjectAdminLogGroupArn",
    });
    // #########################################################
  }
}
