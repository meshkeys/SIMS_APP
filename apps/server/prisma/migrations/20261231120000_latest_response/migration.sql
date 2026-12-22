-- AlterTable
ALTER TABLE "Initiative" ADD COLUMN     "respondedAt" TIMESTAMP(3),
ADD COLUMN     "respondedById" UUID,
ADD COLUMN     "response" TEXT;

-- AlterTable
ALTER TABLE "MeetingAction" ADD COLUMN     "respondedAt" TIMESTAMP(3),
ADD COLUMN     "respondedById" UUID,
ADD COLUMN     "response" TEXT;

-- AlterTable
ALTER TABLE "ProjectTask" ADD COLUMN     "respondedAt" TIMESTAMP(3),
ADD COLUMN     "respondedById" UUID,
ADD COLUMN     "response" TEXT;

-- AlterTable
ALTER TABLE "Task" ADD COLUMN     "respondedAt" TIMESTAMP(3),
ADD COLUMN     "respondedById" UUID,
ADD COLUMN     "response" TEXT;

-- AddForeignKey
ALTER TABLE "Initiative" ADD CONSTRAINT "Initiative_respondedById_fkey" FOREIGN KEY ("respondedById") REFERENCES "Membership"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Task" ADD CONSTRAINT "Task_respondedById_fkey" FOREIGN KEY ("respondedById") REFERENCES "Membership"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProjectTask" ADD CONSTRAINT "ProjectTask_respondedById_fkey" FOREIGN KEY ("respondedById") REFERENCES "Membership"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MeetingAction" ADD CONSTRAINT "MeetingAction_respondedById_fkey" FOREIGN KEY ("respondedById") REFERENCES "Membership"("id") ON DELETE SET NULL ON UPDATE CASCADE;

