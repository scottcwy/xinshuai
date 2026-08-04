-- Rollback for 0017: 受限课程自然日解锁（方案 C）的 chapter.unlock_day。
ALTER TABLE "chapter" DROP COLUMN "unlock_day";
