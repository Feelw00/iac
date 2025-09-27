import { Stack, StackProps, CfnOutput, RemovalPolicy, Fn } from "aws-cdk-lib";
import { aws_ecr as ecr, aws_iam as iam } from "aws-cdk-lib";
import { Construct } from "constructs";

interface ProjectEcrStackProps extends StackProps {
  project: string;
}

export class ProjectEcrStack extends Stack {
  public readonly apiRepository: ecr.Repository;
  public readonly workerRepository: ecr.Repository;
  public readonly adminRepository: ecr.Repository;

  constructor(scope: Construct, id: string, props: ProjectEcrStackProps) {
    super(scope, id, props);

    const { project } = props;

    // Import Base IAM Task Execution Role to add ECR permissions
    // #########################################################
    const baseTaskExecutionRoleArn = Fn.importValue("BaseEcsTaskExecutionRoleArn");
    const taskExecutionRole = iam.Role.fromRoleArn(this, "ImportedTaskExecutionRole", baseTaskExecutionRoleArn);
    // #########################################################

    // ECR Repository 생성
    // #########################################################
    // API
    this.apiRepository = new ecr.Repository(this, "ApiRepository", {
      repositoryName: `${project}-api-repository`,
      imageScanOnPush: true,
      imageTagMutability: ecr.TagMutability.MUTABLE,
      removalPolicy: RemovalPolicy.DESTROY,
    });
    // Worker
    this.workerRepository = new ecr.Repository(this, "WorkerRepository", {
      repositoryName: `${project}-worker-repository`,
      imageScanOnPush: true,
      imageTagMutability: ecr.TagMutability.MUTABLE,
      removalPolicy: RemovalPolicy.DESTROY,
    });
    // Admin
    this.adminRepository = new ecr.Repository(this, "AdminRepository", {
      repositoryName: `${project}-admin-repository`,
      imageScanOnPush: true,
      imageTagMutability: ecr.TagMutability.MUTABLE,
      removalPolicy: RemovalPolicy.DESTROY,
    });
    // #########################################################

    // Grant ECR permissions to Task Execution Role
    // ECR Pull 권한 (이미지 다운로드)
    // #########################################################
    taskExecutionRole.addToPrincipalPolicy(new iam.PolicyStatement({
      sid: "AllowECRPull",
      effect: iam.Effect.ALLOW,
      actions: [
        "ecr:GetDownloadUrlForLayer",
        "ecr:BatchGetImage",
        "ecr:BatchCheckLayerAvailability",
      ],
      resources: [
        this.apiRepository.repositoryArn,
        this.workerRepository.repositoryArn,
        this.adminRepository.repositoryArn,
      ],
    }));
    // #########################################################

    // ECR 인증 권한
    // #########################################################
    taskExecutionRole.addToPrincipalPolicy(new iam.PolicyStatement({
      sid: "AllowECRAuth",
      effect: iam.Effect.ALLOW,
      actions: ["ecr:GetAuthorizationToken"],
      resources: ["*"],
    }));
    // #########################################################

    // Outputs
    // #########################################################
    new CfnOutput(this, "ApiRepositoryUri", {
      value: this.apiRepository.repositoryUri,
      description: "API ECR Repository URI",
      exportName: "ProjectApiRepositoryUri",
    });
    new CfnOutput(this, "ApiRepositoryName", {
      value: this.apiRepository.repositoryName,
      description: "API ECR Repository Name",
      exportName: "ProjectApiRepositoryName",
    });
    new CfnOutput(this, "WorkerRepositoryUri", {
      value: this.workerRepository.repositoryUri,
      description: "Worker ECR Repository URI",
      exportName: "ProjectWorkerRepositoryUri",
    });
    new CfnOutput(this, "WorkerRepositoryName", {
      value: this.workerRepository.repositoryName,
      description: "Worker ECR Repository Name",
      exportName: "ProjectWorkerRepositoryName",
    });
    new CfnOutput(this, "AdminRepositoryUri", {
      value: this.adminRepository.repositoryUri,
      description: "Admin ECR Repository URI",
      exportName: "ProjectAdminRepositoryUri",
    });
    new CfnOutput(this, "AdminRepositoryName", {
      value: this.adminRepository.repositoryName,
      description: "Admin ECR Repository Name",
      exportName: "ProjectAdminRepositoryName",
    });
    // #########################################################
  }
}
