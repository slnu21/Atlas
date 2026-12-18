using System.Runtime.InteropServices;
using System.Runtime.Versioning;
using Microsoft.Win32;

namespace ProjectManager.AppHost.ClaudeSetup;

/// <summary>
/// HKCU\Environment 의 Path 읽기·쓰기. Environment.Get/SetEnvironmentVariable(User) 는 값을 펼쳐 읽고
/// REG_SZ 로 다시 써서 %USERPROFILE% 같은 표기를 지워 버리므로, 레지스트리를 직접 다루고 원래 종류를 보존한다.
/// 쓰고 나면 WM_SETTINGCHANGE 를 보내 새로 여는 터미널부터 반영되게 한다(이미 열린 터미널은 다시 열어야 한다).
/// </summary>
[SupportedOSPlatform("windows")]
public static class UserPathRegistry
{
    private const string KeyPath = "Environment";
    private const string ValueName = "Path";

    public static string Read()
    {
        using var key = Registry.CurrentUser.OpenSubKey(KeyPath);
        return key?.GetValue(ValueName, string.Empty, RegistryValueOptions.DoNotExpandEnvironmentNames) as string
            ?? string.Empty;
    }

    public static void Write(string value)
    {
        using (var key = Registry.CurrentUser.CreateSubKey(KeyPath, writable: true))
        {
            var kind = key.GetValueNames().Contains(ValueName, StringComparer.OrdinalIgnoreCase)
                ? key.GetValueKind(ValueName)
                : RegistryValueKind.ExpandString;
            if (kind != RegistryValueKind.String && kind != RegistryValueKind.ExpandString)
                kind = RegistryValueKind.ExpandString;
            key.SetValue(ValueName, value, kind);
        }
        Broadcast();
    }

    private static void Broadcast()
    {
        const int HWND_BROADCAST = 0xffff;
        const int WM_SETTINGCHANGE = 0x001A;
        const int SMTO_ABORTIFHUNG = 0x0002;
        SendMessageTimeout(new IntPtr(HWND_BROADCAST), WM_SETTINGCHANGE, IntPtr.Zero, "Environment",
            SMTO_ABORTIFHUNG, 1000, out _);
    }

    [DllImport("user32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    private static extern IntPtr SendMessageTimeout(IntPtr hWnd, int msg, IntPtr wParam, string lParam,
        int flags, int timeout, out IntPtr result);
}
