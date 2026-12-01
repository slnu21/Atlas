using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace ProjectManager.Infrastructure.Migrations
{
    /// <inheritdoc />
    public partial class WorklogSources : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<DateTime>(
                name: "CompletedAt",
                table: "WbsSubtasks",
                type: "TEXT",
                nullable: true);

            // 이미 완료된 서브태스크는 마지막 수정 시각을 완료 시각으로 본다(최선 추정 — UpdatedAt 은 UTC).
            migrationBuilder.Sql("UPDATE WbsSubtasks SET CompletedAt = UpdatedAt WHERE IsDone = 1 AND CompletedAt IS NULL;");

            migrationBuilder.AddColumn<int>(
                name: "ProjectId",
                table: "TodoItems",
                type: "INTEGER",
                nullable: true);

            migrationBuilder.CreateIndex(
                name: "IX_TodoItems_ProjectId",
                table: "TodoItems",
                column: "ProjectId");

            migrationBuilder.AddForeignKey(
                name: "FK_TodoItems_Projects_ProjectId",
                table: "TodoItems",
                column: "ProjectId",
                principalTable: "Projects",
                principalColumn: "Id",
                onDelete: ReferentialAction.SetNull);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropForeignKey(
                name: "FK_TodoItems_Projects_ProjectId",
                table: "TodoItems");

            migrationBuilder.DropIndex(
                name: "IX_TodoItems_ProjectId",
                table: "TodoItems");

            migrationBuilder.DropColumn(
                name: "CompletedAt",
                table: "WbsSubtasks");

            migrationBuilder.DropColumn(
                name: "ProjectId",
                table: "TodoItems");
        }
    }
}
