ALTER TABLE `tasks` ADD `status_before_done` text;--> statement-breakpoint
UPDATE `tasks` SET `due_date` = COALESCE(`due_date`, `created_at`) WHERE `due_date` IS NULL;--> statement-breakpoint
ALTER TABLE `checklist_items` ADD `due_date` integer;--> statement-breakpoint
ALTER TABLE `checklist_items` ADD `assignee_id` text REFERENCES `users`(`id`);--> statement-breakpoint
UPDATE `checklist_items`
SET
  `due_date` = (
    SELECT `tasks`.`due_date` FROM `tasks` WHERE `tasks`.`id` = `checklist_items`.`task_id`
  ),
  `assignee_id` = (
    SELECT COALESCE(`tasks`.`assignee_id`, `tasks`.`reporter_id`)
    FROM `tasks`
    WHERE `tasks`.`id` = `checklist_items`.`task_id`
  );--> statement-breakpoint
INSERT INTO `checklist_items` (
  `id`,
  `task_id`,
  `title`,
  `completed`,
  `position`,
  `created_at`,
  `updated_at`,
  `due_date`,
  `assignee_id`
)
SELECT
  'checklist_' || `tasks`.`id`,
  `tasks`.`id`,
  `tasks`.`title`,
  CASE WHEN `tasks`.`status` = 'done' THEN 1 ELSE 0 END,
  1,
  `tasks`.`created_at`,
  `tasks`.`updated_at`,
  `tasks`.`due_date`,
  COALESCE(
    `tasks`.`assignee_id`,
    `tasks`.`reporter_id`,
    (
      SELECT `project_members`.`user_id`
      FROM `project_members`
      WHERE `project_members`.`project_id` = `tasks`.`project_id`
      ORDER BY CASE WHEN `project_members`.`role` = 'owner' THEN 0 ELSE 1 END
      LIMIT 1
    )
  )
FROM `tasks`
WHERE NOT EXISTS (
  SELECT 1 FROM `checklist_items` WHERE `checklist_items`.`task_id` = `tasks`.`id`
);--> statement-breakpoint
UPDATE `checklist_items`
SET `assignee_id` = (
  SELECT COALESCE(
    `tasks`.`assignee_id`,
    `tasks`.`reporter_id`,
    (
      SELECT `project_members`.`user_id`
      FROM `project_members`
      INNER JOIN `tasks` ON `tasks`.`project_id` = `project_members`.`project_id`
      WHERE `tasks`.`id` = `checklist_items`.`task_id`
      ORDER BY CASE WHEN `project_members`.`role` = 'owner' THEN 0 ELSE 1 END
      LIMIT 1
    )
  )
  FROM `tasks`
  WHERE `tasks`.`id` = `checklist_items`.`task_id`
)
WHERE `assignee_id` IS NULL;--> statement-breakpoint
UPDATE `checklist_items`
SET `due_date` = (
  SELECT `tasks`.`due_date` FROM `tasks` WHERE `tasks`.`id` = `checklist_items`.`task_id`
)
WHERE `due_date` IS NULL;--> statement-breakpoint
UPDATE `tasks` SET `assignee_id` = NULL;--> statement-breakpoint
CREATE INDEX `checklist_items_assignee_id_idx` ON `checklist_items` (`assignee_id`);--> statement-breakpoint
CREATE INDEX `checklist_items_due_date_idx` ON `checklist_items` (`due_date`);
