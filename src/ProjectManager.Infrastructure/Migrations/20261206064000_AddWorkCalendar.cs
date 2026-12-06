using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace ProjectManager.Infrastructure.Migrations
{
    /// <inheritdoc />
    public partial class AddWorkCalendar : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.CreateTable(
                name: "AppSettings",
                columns: table => new
                {
                    Key = table.Column<string>(type: "TEXT", maxLength: 64, nullable: false),
                    Value = table.Column<string>(type: "TEXT", maxLength: 200, nullable: false, defaultValue: "")
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_AppSettings", x => x.Key);
                });

            migrationBuilder.CreateTable(
                name: "CalendarDays",
                columns: table => new
                {
                    Id = table.Column<int>(type: "INTEGER", nullable: false)
                        .Annotation("Sqlite:Autoincrement", true),
                    Date = table.Column<DateTime>(type: "TEXT", nullable: false),
                    Name = table.Column<string>(type: "TEXT", maxLength: 200, nullable: false, defaultValue: ""),
                    Kind = table.Column<string>(type: "TEXT", maxLength: 16, nullable: false, defaultValue: "Holiday"),
                    Source = table.Column<string>(type: "TEXT", maxLength: 16, nullable: false, defaultValue: "Manual"),
                    CreatedAt = table.Column<DateTime>(type: "TEXT", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_CalendarDays", x => x.Id);
                });

            migrationBuilder.CreateIndex(
                name: "IX_CalendarDays_Date",
                table: "CalendarDays",
                column: "Date",
                unique: true);

            // 근무 달력 공휴일 반영 초기값 — 기존 데이터가 있으면(업데이트) 'ask'(첫 실행 때 진척률이 바뀐다고 알리고 묻는다),
            // 빈 DB(새로 설치)면 'on'(처음부터 한국 공휴일 반영). 사용자 결정 2026-12-06.
            migrationBuilder.Sql(
                "INSERT INTO AppSettings (Key, Value) SELECT 'calendar.holidays', " +
                "CASE WHEN EXISTS (SELECT 1 FROM Projects) THEN 'ask' ELSE 'on' END;");
            migrationBuilder.Sql("INSERT INTO AppSettings (Key, Value) VALUES ('calendar.country', 'KR');");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "AppSettings");

            migrationBuilder.DropTable(
                name: "CalendarDays");
        }
    }
}
