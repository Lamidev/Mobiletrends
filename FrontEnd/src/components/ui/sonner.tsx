'use client';

import { Toaster as Sonner, toast } from 'sonner';

type ToasterProps = React.ComponentProps<typeof Sonner>;

const Toaster = ({ ...props }: ToasterProps) => {
  return (
    <Sonner
      theme="light"
      position="bottom-right"
      richColors
      closeButton
      className="toaster group font-sans"
      toastOptions={{
        style: {
          width: 'fit-content',
          minWidth: '190px',
          maxWidth: '340px',
          padding: '10px 32px 10px 14px',
        },
        classNames: {
          toast:
            'group toast !w-fit !min-w-[190px] !max-w-[340px] !rounded-[10px] !text-[13px] group-[.toaster]:bg-background group-[.toaster]:text-foreground group-[.toaster]:border-border group-[.toaster]:shadow-lg font-sans',
          title: '!text-[13px] !font-semibold !leading-snug',
          description: '!text-[12px] group-[.toast]:text-muted-foreground',
          actionButton:
            'group-[.toast]:bg-[#0C1172] group-[.toast]:text-white',
          cancelButton:
            'group-[.toast]:bg-muted group-[.toast]:text-muted-foreground',
        },
      }}
      {...props}
    />
  );
};

export { Toaster, toast };
